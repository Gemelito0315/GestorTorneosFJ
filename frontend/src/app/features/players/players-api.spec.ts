import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { PLAYERS_URL, PlayersApi, filtersToParams, toFormData } from './players-api';

describe('filtersToParams', () => {
  it('omite filtros vacíos y la página 1', () => {
    expect(filtersToParams({ search: '  ', city: '', page: 1 })).toEqual({});
  });
  it('incluye los filtros con valor', () => {
    expect(filtersToParams({ search: ' josé ', city: 'Bogotá', hasAccount: false, page: 3, limit: 10 })).toEqual({
      search: 'josé',
      city: 'Bogotá',
      hasAccount: false,
      page: 3,
      limit: 10,
    });
  });
});

describe('toFormData', () => {
  it('al crear incluye email y foto', () => {
    const photo = new Blob(['x'], { type: 'image/jpeg' });
    const form = toFormData({ name: ' José ', city: 'Bogotá', email: 'j@x.com', photo }, 'create');
    expect(form.get('name')).toBe('José');
    expect(form.get('email')).toBe('j@x.com');
    expect((form.get('photo') as File).name).toBe('foto.jpg');
  });
  it('al editar nunca envía email y puede pedir quitar la foto', () => {
    const form = toFormData({ name: 'José', city: 'Bogotá', email: 'j@x.com', removePhoto: true }, 'edit');
    expect(form.has('email')).toBe(false);
    expect(form.get('removePhoto')).toBe('true');
  });
  it('envía la categoría; vacía = sin categoría', () => {
    expect(toFormData({ name: 'José', city: 'Bogotá', category: 'PRIMERA' }, 'create').get('category')).toBe('PRIMERA');
    expect(toFormData({ name: 'José', city: 'Bogotá', category: null }, 'edit').get('category')).toBe('');
    expect(toFormData({ name: 'José', city: 'Bogotá' }, 'edit').has('category')).toBe(false);
  });
  it('filtra por categoría', () => {
    expect(filtersToParams({ category: 'ELITE' })).toEqual({ category: 'ELITE' });
    expect(filtersToParams({ category: '' })).toEqual({});
  });
});

describe('PlayersApi', () => {
  let api: PlayersApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(PlayersApi);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('listAdmin llama a /admin/players con los filtros', async () => {
    const promise = api.listAdmin({ search: 'jose', hasAccount: true, page: 2 });
    const req = http.expectOne((r) => r.url === `${environment.apiUrl}/admin/players`);
    expect(req.request.params.get('search')).toBe('jose');
    expect(req.request.params.get('hasAccount')).toBe('true');
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ items: [], total: 0, page: 2, limit: 10, totalPages: 1 });
    await promise;
  });

  it('create envía multipart/form-data', async () => {
    const promise = api.create({ name: 'Ana', city: 'Cali' });
    const req = http.expectOne(PLAYERS_URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeInstanceOf(FormData);
    req.flush({ player: { id: 1 } });
    await promise;
  });

  it('acciones de cuenta usan las rutas correctas', async () => {
    const reset = api.resetPassword(5);
    http.expectOne(`${PLAYERS_URL}/5/reset-password`).flush({ temporaryPassword: 'Abc123456789' });
    expect(await reset).toBe('Abc123456789');

    const deactivate = api.setAccountActive(5, false);
    const req = http.expectOne(`${PLAYERS_URL}/5/account/deactivate`);
    expect(req.request.method).toBe('PATCH');
    req.flush({});
    await deactivate;
  });
});
