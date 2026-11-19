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
  /** Elige quién salió con la bola blanca (0 = jugador A, 1 = jugador B). */
  function white(f: Awaited<ReturnType<typeof render>>, index: 0 | 1) {
    (el(f).querySelectorAll('.break .choice input')[index] as HTMLInputElement).click();
    f.detectChanges();
  }

  afterEach(() => http.match(() => true).forEach((r) => r.flush({})));

  it('calcula el ganador en vivo y muestra errores por campo', async () => {
    const f = await render(adminMatch());
    expect(summary(f)).toContain('Completa los números');

    white(f, 0);
    type(f, { caromsA: 30, caromsB: 18, inningsA: 35, inningsB: 34, highRunA: 6, highRunInningA: 3, highRunB: 4, highRunInningB: 20 });
    expect(summary(f)).toBe('Gana José Pérez (llegó a su distancia)');

    type(f, { highRunB: 19 });
    expect(el(f).textContent).toContain('La mayor serie no puede superar las carambolas.');
  });

  it('si terminan igualados en eliminación, aparece la sección de desempate y es obligatoria', async () => {
    const f = await render(adminMatch());
    expect(el(f).querySelector('.tiebreak')).toBeNull();
    white(f, 0);
    type(f, { caromsA: 22, caromsB: 22, inningsA: 50, inningsB: 50, highRunA: 4, highRunInningA: 1, highRunB: 5, highRunInningB: 2 });
    expect(el(f).querySelector('.tiebreak')).not.toBeNull();
    expect(summary(f)).toContain('desempate');

    type(f, { tiebreakA: 1, tiebreakB: 3 });
    expect(summary(f)).toBe('Gana Martín Gómez (por desempate)');
  });

  it('con hándicap muestra la ventaja y el puntaje "12 (+5) = 17"', async () => {
    const f = await render(adminMatch({}, { handicap: true, targetA: 20, targetB: 15, advantageB: 5, allowDraws: true }));
    expect(el(f).textContent).toContain('ventaja +5');
    white(f, 1);
    type(f, { caromsA: 16, caromsB: 12, inningsA: 50, inningsB: 50, highRunA: 3, highRunInningA: 7, highRunB: 2, highRunInningB: 8 });
    expect(el(f).textContent).toContain('Puntaje: 12 (+5) = 17');
    expect(summary(f)).toBe('Gana Martín Gómez (mayor puntaje al límite de entradas)');
  });

  it('guarda con el updatedAt visto y vuelve al listado', async () => {
    const f = await render(adminMatch());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    white(f, 0);
    type(f, { caromsA: 30, caromsB: 18, inningsA: 35, inningsB: 34, highRunA: 6, highRunInningA: 3, highRunB: 4, highRunInningB: 20 });
    (el(f).querySelector('button[type=submit]') as HTMLButtonElement).click();
    const req = http.expectOne(`${ADMIN_MATCHES_URL}/1/result`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toMatchObject({
      breakSide: 'A', caromsA: 30, caromsB: 18, inningsA: 35, inningsB: 34, highRunInningA: 3, highRunInningB: 20,
      expectedUpdatedAt: '2026-11-20T00:00:00.000Z',
    });
    req.flush(adminMatch());
    await f.whenStable();
    expect(navigate).toHaveBeenCalledWith('/admin/torneos/7/partidas');
  });

  it('una corrección precarga el resultado guardado', async () => {
    const f = await render(
      adminMatch({
        match: makeMatch(
          { status: 'FINALIZADA' },
          { breakSide: 'B', caromsA: 30, caromsB: 21, inningsA: 40, inningsB: 40, highRunA: 5, highRunB: 4, highRunInningA: 9, highRunInningB: 2, winnerId: 1, winnerSide: 'A', outcome: 'NORMAL' },
        ),
      }),
    );
    expect(el(f).querySelector('h1')?.textContent).toContain('Corregir resultado');
    expect((el(f).querySelector('#f-caromsB') as HTMLInputElement).value).toBe('21');
    expect((el(f).querySelector('#f-highRunInningA') as HTMLInputElement).value).toBe('9');
    expect((el(f).querySelectorAll('.break .choice input')[1] as HTMLInputElement).checked).toBe(true);
  });

  it('sin elegir la blanca no se guarda', async () => {
    const f = await render(adminMatch());
    type(f, { caromsA: 30, caromsB: 18, inningsA: 35, inningsB: 34, highRunA: 6, highRunInningA: 3, highRunB: 4, highRunInningB: 20 });
    (el(f).querySelector('button[type=submit]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el(f).textContent).toContain('Elige quién salió con la blanca.');
    http.expectNone(`${ADMIN_MATCHES_URL}/1/result`);
  });

  it('sin contrasalida completa las entradas de la amarilla con una menos que la blanca', async () => {
    const f = await render(adminMatch());
    expect(el(f).textContent).toContain('Sin contrasalida');
    white(f, 0);
    type(f, { caromsA: 30, inningsA: 35 });
    await f.whenStable();
    f.detectChanges();
    expect((el(f).querySelector('#f-inningsB') as HTMLInputElement).value).toBe('34');
    expect(el(f).querySelector('.ball-chip')?.textContent).toContain('Blanca');
  });
});
