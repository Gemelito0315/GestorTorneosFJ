import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { AutoBracketInfo } from '../../../core/api/api.types';
import { ADMIN_TOURNAMENTS_URL } from '../../tournaments/tournaments-api';
import { AutoBracketCard } from './auto-bracket-card';

const info = (over: Partial<AutoBracketInfo> = {}): AutoBracketInfo => ({
  phaseId: 2,
  phaseIndex: 1,
  phaseName: 'Eliminación',
  entrants: 123,
  qualifiers: 122,
  adjustment: { bracketSize: 128, direct: 6, adjustmentPlayers: 116, adjustmentMatches: 58, nextRound: 64 },
  upToDate: false,
  playedMatches: 0,
  ...over,
});

// jsdom no implementa <dialog>.showModal()/close(): se simulan con el atributo "open"
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function render(value: AutoBracketInfo, canGenerate = true) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(AutoBracketCard);
  fixture.componentRef.setInput('tournamentId', 7);
  fixture.componentRef.setInput('info', value);
  fixture.componentRef.setInput('canGenerate', canGenerate);
  fixture.detectChanges();
  return fixture;
}

describe('AutoBracketCard ("Generar cuadro")', () => {
  it('cuadro desactualizado: explica la ronda de ajuste y ofrece "Generar cuadro"', async () => {
    const fixture = render(info());
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Hoy clasifican 122');
    expect(el.textContent).toContain('6 pasan directo a ronda de 64 y 116 juegan la ronda de ajuste (58 partidas)');
    expect(el.textContent).toContain('El cuadro actual tiene 123 lugares');

    const generated = vi.fn();
    fixture.componentInstance.generated.subscribe(generated);
    (el.querySelector('.auto .btn--primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    const confirm = [...el.querySelectorAll('[modal-actions] .btn--primary')][0] as HTMLButtonElement;
    expect(el.textContent).toContain('se pierde su programación');
    confirm.click();

    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne(`${ADMIN_TOURNAMENTS_URL}/7/knockout`);
    expect(req.request.method).toBe('POST');
    req.flush({});
    await fixture.whenStable();
    expect(generated).toHaveBeenCalled();
    http.verify();
  });

  it('al día: sin botón, con la marca "Al día"', () => {
    const el = render(info({ entrants: 122, upToDate: true })).nativeElement as HTMLElement;
    expect(el.querySelector('.auto .btn')).toBeNull();
    expect(el.textContent).toContain('Al día');
  });

  it('sin permiso (eliminación empezada) no hay botón y avisa de los lugares vacantes', () => {
    const el = render(info({ playedMatches: 2 }), false).nativeElement as HTMLElement;
    expect(el.querySelector('.auto .btn')).toBeNull();
    expect(el.textContent).toContain('quedan vacantes');
  });
});
