import { TestBed } from '@angular/core/testing';
import { ToastService } from '../../../core/ui/toast.service';
import { SheetPhotoField } from '../../admin/matches/sheet-photo-field';
import { CoverPicker } from './cover-picker';
import { VenuesEditor } from './venues-editor';

/** Simula que el usuario eligió `file` en el <input type="file">. */
function choose(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}
const png = (bytes = 1000) => new File([new Uint8Array(bytes)], 'foto.png', { type: 'image/png' });

describe('Imágenes y sedes (componentes del panel)', () => {
  const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn() };

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:vista-previa');
    URL.revokeObjectURL = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: ToastService, useValue: toast }] });
  });
  afterEach(() => vi.clearAllMocks());

  describe('SheetPhotoField (planilla)', () => {
    it('valida en el cliente: rechaza un GIF y una foto de más de 5 MB', () => {
      const fixture = TestBed.createComponent(SheetPhotoField);
      fixture.componentRef.setInput('canEdit', true);
      fixture.detectChanges();
      const input = (fixture.nativeElement as HTMLElement).querySelector('input[type=file]') as HTMLInputElement;
      choose(input, new File(['x'], 'a.gif', { type: 'image/gif' }));
      choose(input, png(5 * 1024 * 1024 + 1));
      expect(toast.error).toHaveBeenCalledTimes(2);
      expect(fixture.componentInstance.file()).toBeNull();
    });

    it('una foto válida queda lista para subir al guardar, con vista previa local', () => {
      const fixture = TestBed.createComponent(SheetPhotoField);
      fixture.componentRef.setInput('canEdit', true);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      choose(el.querySelector('input[type=file]') as HTMLInputElement, png());
      fixture.detectChanges();
      expect(fixture.componentInstance.file()?.name).toBe('foto.png');
      expect(el.querySelector('.sheet__thumb img')?.getAttribute('src')).toBe('blob:vista-previa');
      expect(el.textContent).toContain('se sube al guardar');
    });

    it('"Quitar foto" marca la foto guardada para borrar', () => {
      const fixture = TestBed.createComponent(SheetPhotoField);
      fixture.componentRef.setInput('canEdit', true);
      fixture.componentRef.setInput('savedUrl', 'http://localhost:3000/uploads/matches/a.webp');
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      (el.querySelector('.sheet__remove') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(fixture.componentInstance.removed()).toBe(true);
      expect(el.querySelector('.sheet__thumb')).toBeNull();
    });

    it('sin permiso de edición no se puede elegir archivo', () => {
      const fixture = TestBed.createComponent(SheetPhotoField);
      fixture.detectChanges();
      expect(((fixture.nativeElement as HTMLElement).querySelector('input[type=file]') as HTMLInputElement).disabled).toBe(true);
    });
  });

  describe('CoverPicker (portada)', () => {
    it('emite la imagen válida y rechaza la inválida', () => {
      const fixture = TestBed.createComponent(CoverPicker);
      const picked: File[] = [];
      fixture.componentInstance.picked.subscribe((f) => picked.push(f));
      fixture.detectChanges();
      const input = (fixture.nativeElement as HTMLElement).querySelector('input[type=file]') as HTMLInputElement;
      choose(input, new File(['x'], 'a.txt', { type: 'text/plain' }));
      choose(input, png());
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(picked.map((f) => f.name)).toEqual(['foto.png']);
    });

    it('con portada muestra la imagen; deshabilitado no ofrece cambiarla', () => {
      const fixture = TestBed.createComponent(CoverPicker);
      fixture.componentRef.setInput('url', 'http://localhost:3000/uploads/tournaments/p.webp');
      fixture.componentRef.setInput('disabled', true);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('img')?.getAttribute('src')).toContain('/tournaments/p.webp');
      expect(el.querySelector('input[type=file]')).toBeNull();
    });
  });

  describe('VenuesEditor (sedes)', () => {
    it('agrega sedes, avisa nombres repetidos (sin importar mayúsculas), suma las mesas y quita', () => {
      const fixture = TestBed.createComponent(VenuesEditor);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const add = () => (el.querySelector('.venues__head button') as HTMLButtonElement).click();
      add();
      add();
      fixture.detectChanges();
      const names = el.querySelectorAll<HTMLInputElement>('input[maxlength="120"][placeholder]');
      names[0].value = 'Club Norte';
      names[0].dispatchEvent(new Event('input'));
      names[1].value = 'club norte';
      names[1].dispatchEvent(new Event('input'));
      const tables = el.querySelectorAll<HTMLInputElement>('input[type=number]');
      tables[1].value = '6';
      tables[1].dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(el.querySelectorAll('.form-error')).toHaveLength(2);
      expect(el.querySelector('.venues__summary')?.textContent).toContain('2 sedes · 10 mesas');
      expect(fixture.componentInstance.venues().map((v) => [v.name, v.tableCount])).toEqual([['Club Norte', 4], ['club norte', 6]]);

      (el.querySelector('.venue__title button') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(fixture.componentInstance.venues()).toHaveLength(1);
      expect(el.querySelectorAll('.form-error')).toHaveLength(0);
    });

    it('la cantidad de mesas queda entre 1 y 99', () => {
      const fixture = TestBed.createComponent(VenuesEditor);
      fixture.componentRef.setInput('venues', [{ id: 'a', name: 'Club', tableCount: 4 }]);
      fixture.detectChanges();
      const input = (fixture.nativeElement as HTMLElement).querySelector('input[type=number]') as HTMLInputElement;
      input.value = '500';
      input.dispatchEvent(new Event('input'));
      expect(fixture.componentInstance.venues()[0].tableCount).toBe(99);
    });
  });
});
