import { TestBed } from '@angular/core/testing';
import { PlayerAvatar, avatarColor } from './player-avatar';

function render(inputs: { name: string; photoUrl?: string | null; decorative?: boolean }) {
  const fixture = TestBed.createComponent(PlayerAvatar);
  fixture.componentRef.setInput('name', inputs.name);
  if (inputs.photoUrl !== undefined) fixture.componentRef.setInput('photoUrl', inputs.photoUrl);
  if (inputs.decorative !== undefined) fixture.componentRef.setInput('decorative', inputs.decorative);
  fixture.detectChanges();
  return fixture;
}

describe('PlayerAvatar', () => {
  it('sin foto muestra las iniciales con nombre accesible', () => {
    const el = render({ name: 'José Pérez' }).nativeElement as HTMLElement;
    const initials = el.querySelector('.avatar__initials')!;
    expect(initials.textContent?.trim()).toBe('JP');
    expect(initials.getAttribute('aria-label')).toBe('José Pérez');
    expect(el.querySelector('img')).toBeNull();
  });

  it('con foto muestra la imagen con texto alternativo', () => {
    const el = render({ name: 'Ana', photoUrl: 'http://x/ana.webp' }).nativeElement as HTMLElement;
    const img = el.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('http://x/ana.webp');
    expect(img.getAttribute('alt')).toBe('Foto de Ana');
  });

  it('si la foto no carga, vuelve a las iniciales', () => {
    const fixture = render({ name: 'Ana Gómez', photoUrl: 'http://x/rota.webp' });
    (fixture.nativeElement as HTMLElement).querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.avatar__initials')?.textContent?.trim()).toBe('AG');
  });

  it('decorativo: oculto para lectores de pantalla', () => {
    const el = render({ name: 'Ana', decorative: true }).nativeElement as HTMLElement;
    expect(el.querySelector('.avatar__initials')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('el color es estable para el mismo nombre', () => {
    expect(avatarColor('José Pérez')).toBe(avatarColor('José Pérez'));
  });
});
