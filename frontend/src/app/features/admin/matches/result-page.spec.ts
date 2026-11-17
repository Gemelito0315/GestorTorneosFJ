import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { AdminMatchDetail } from '../../../core/api/api.types';
import { ADMIN_MATCHES_URL } from '../../matches/matches-api';
import { adminMatch, makeMatch } from '../../matches/testing';
import { ResultPage } from './result-page';

describe('ResultPage (carga de resultados)', () => {
  let http: HttpTestingController;

  async function render(detail: AdminMatchDetail) {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ResultPage);
    fixture.componentRef.setInput('id', String(detail.match.id));
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne(`${ADMIN_MATCHES_URL}/${detail.match.id}`).flush(detail);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
  function type(f: Awaited<ReturnType<typeof render>>, values: Record<string, number>) {
    for (const [field, value] of Object.entries(values)) {
      const input = el(f).querySelector(`#f-${field}`) as HTMLInputElement;
      input.value = String(value);
      input.dispatchEvent(new Event('input'));
    }
    f.detectChanges();
  }
  const summary = (f: Awaited<ReturnType<typeof render>>) => el(f).querySelector('.savebar__summary')?.textContent?.trim();

  afterEach(() => http.match(() => true).forEach((r) => r.flush({})));

  it('calcula el ganador en vivo y muestra errores por campo', async () => {
    const f = await render(adminMatch());
    expect(summary(f)).toContain('Completa los números');

    type(f, { caromsA: 30, caromsB: 18, innings: 35, highRunA: 6, highRunB: 4 });
    expect(summary(f)).toBe('Gana José Pérez (llegó a su distancia)');

    type(f, { highRunB: 19 });
    expect(el(f).textContent).toContain('La mayor serie no puede superar las carambolas.');
  });

  it('si terminan igualados en eliminación, aparece la sección de desempate y es obligatoria', async () => {
    const f = await render(adminMatch());
    expect(el(f).querySelector('.tiebreak')).toBeNull();
    type(f, { caromsA: 22, caromsB: 22, innings: 50, highRunA: 4, highRunB: 5 });
    expect(el(f).querySelector('.tiebreak')).not.toBeNull();
    expect(summary(f)).toContain('desempate');

    type(f, { tiebreakA: 1, tiebreakB: 3 });
    expect(summary(f)).toBe('Gana Martín Gómez (por desempate)');
  });

  it('con hándicap muestra la ventaja y el puntaje "12 (+5) = 17"', async () => {
    const f = await render(adminMatch({}, { handicap: true, targetA: 20, targetB: 15, advantageB: 5, allowDraws: true }));
    expect(el(f).textContent).toContain('ventaja +5');
    type(f, { caromsA: 16, caromsB: 12, innings: 50, highRunA: 3, highRunB: 2 });
    expect(el(f).textContent).toContain('Puntaje: 12 (+5) = 17');
    expect(summary(f)).toBe('Gana Martín Gómez (mayor puntaje al límite de entradas)');
  });

  it('guarda con el updatedAt visto y vuelve al listado', async () => {
    const f = await render(adminMatch());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    type(f, { caromsA: 30, caromsB: 18, innings: 35, highRunA: 6, highRunB: 4 });
    (el(f).querySelector('button[type=submit]') as HTMLButtonElement).click();
    const req = http.expectOne(`${ADMIN_MATCHES_URL}/1/result`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toMatchObject({ caromsA: 30, caromsB: 18, innings: 35, expectedUpdatedAt: '2026-11-20T00:00:00.000Z' });
    req.flush(adminMatch());
    await f.whenStable();
    expect(navigate).toHaveBeenCalledWith('/admin/torneos/7/partidas');
  });

  it('una corrección precarga el resultado guardado', async () => {
    const f = await render(
      adminMatch({
        match: makeMatch({ status: 'FINALIZADA' }, { caromsA: 30, caromsB: 21, innings: 40, highRunA: 5, highRunB: 4, winnerId: 1, winnerSide: 'A', outcome: 'NORMAL' }),
      }),
    );
    expect(el(f).querySelector('h1')?.textContent).toContain('Corregir resultado');
    expect((el(f).querySelector('#f-caromsB') as HTMLInputElement).value).toBe('21');
  });
});
