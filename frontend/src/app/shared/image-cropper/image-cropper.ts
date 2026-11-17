import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from '../icon/icon';

const OUTPUT_SIZE = 800;
const MAX_ZOOM = 3;
const KEY_STEP = 10;

/**
 * Recortador cuadrado sin dependencias externas.
 *  - Arrastra la foto (ratón o dedo) para encuadrar; el control deslizante hace zoom.
 *  - Teclado: flechas para mover, + / − para zoom.
 *  - `crop()` devuelve un JPEG cuadrado de hasta 800×800 (el backend lo convierte a WEBP).
 */
@Component({
  selector: 'app-image-cropper',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #viewport
      class="cropper__viewport"
      tabindex="0"
      role="group"
      aria-label="Encuadre de la foto. Arrastra o usa las flechas para mover y las teclas más y menos para el zoom."
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerup)="dragging = false"
      (pointercancel)="dragging = false"
      (keydown)="onKey($event)"
    >
      @if (src(); as url) {
        <img
          #image
          [src]="url"
          alt=""
          draggable="false"
          (load)="onImageLoad()"
          [style.width.px]="displayWidth()"
          [style.transform]="'translate(' + offsetX() + 'px,' + offsetY() + 'px)'"
        />
      }
      <span class="cropper__frame" aria-hidden="true"></span>
    </div>
    <label class="cropper__zoom">
      <app-icon name="zoom-in" [size]="18" />
      <span class="visually-hidden">Zoom</span>
      <input type="range" min="1" [max]="maxZoom" step="0.01" [value]="zoom()" (input)="onZoomInput($event)" />
    </label>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
    }
    .cropper__viewport {
      position: relative;
      width: min(100%, 280px);
      aspect-ratio: 1;
      overflow: hidden;
      border-radius: var(--radius-md);
      background: var(--color-surface-alt);
      cursor: grab;
      touch-action: none; /* el arrastre no hace scroll en el celular */
      user-select: none;
    }
    .cropper__viewport:active {
      cursor: grabbing;
    }
    img {
      position: absolute;
      top: 0;
      left: 0;
      max-width: none;
      transform-origin: 0 0;
      pointer-events: none;
    }
    .cropper__frame {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      box-shadow: 0 0 0 999px rgb(29 36 51 / 0.35); /* oscurece fuera del círculo del avatar */
      outline: 2px solid rgb(255 255 255 / 0.9);
      outline-offset: -2px;
      pointer-events: none;
    }
    .cropper__zoom {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      width: min(100%, 280px);
      input { flex: 1; }
    }
  `,
})
export class ImageCropper {
  readonly file = input.required<Blob>();

  protected readonly maxZoom = MAX_ZOOM;
  protected readonly src = signal<string | null>(null);
  protected readonly zoom = signal(1);
  protected readonly offsetX = signal(0);
  protected readonly offsetY = signal(0);
  private readonly natural = signal({ width: 0, height: 0 });
  private readonly viewportSize = signal(0);

  private readonly viewport = viewChild.required<ElementRef<HTMLDivElement>>('viewport');
  private readonly image = viewChild<ElementRef<HTMLImageElement>>('image');

  protected dragging = false;
  private dragStart = { x: 0, y: 0, offsetX: 0, offsetY: 0 };

  /** Escala que hace que el lado corto de la foto llene el cuadro. */
  private readonly baseScale = computed(() => {
    const { width, height } = this.natural();
    return width && height ? this.viewportSize() / Math.min(width, height) : 1;
  });
  private readonly scale = computed(() => this.baseScale() * this.zoom());
  protected readonly displayWidth = computed(() => this.natural().width * this.scale());

  constructor() {
    // Nueva foto → nueva URL temporal (y se libera la anterior)
    effect((onCleanup) => {
      const url = URL.createObjectURL(this.file());
      this.src.set(url);
      onCleanup(() => URL.revokeObjectURL(url));
    });
    inject(DestroyRef).onDestroy(() => this.src.set(null));
  }

  protected onImageLoad() {
    const img = this.image()?.nativeElement;
    if (!img) return;
    this.natural.set({ width: img.naturalWidth, height: img.naturalHeight });
    this.viewportSize.set(this.viewport().nativeElement.clientWidth);
    this.zoom.set(1);
    // Centrado
    const size = this.viewportSize();
    this.offsetX.set((size - img.naturalWidth * this.baseScale()) / 2);
    this.offsetY.set((size - img.naturalHeight * this.baseScale()) / 2);
  }

  protected onPointerDown(event: PointerEvent) {
    this.dragging = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.dragStart = { x: event.clientX, y: event.clientY, offsetX: this.offsetX(), offsetY: this.offsetY() };
  }

  protected onPointerMove(event: PointerEvent) {
    if (!this.dragging) return;
    this.moveTo(
      this.dragStart.offsetX + event.clientX - this.dragStart.x,
      this.dragStart.offsetY + event.clientY - this.dragStart.y,
    );
  }

  protected onZoomInput(event: Event) {
    this.setZoom(Number((event.target as HTMLInputElement).value));
  }

  protected onKey(event: KeyboardEvent) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [KEY_STEP, 0],
      ArrowRight: [-KEY_STEP, 0],
      ArrowUp: [0, KEY_STEP],
      ArrowDown: [0, -KEY_STEP],
    };
    if (moves[event.key]) {
      const [dx, dy] = moves[event.key];
      this.moveTo(this.offsetX() + dx, this.offsetY() + dy);
    } else if (event.key === '+' || event.key === '=') {
      this.setZoom(this.zoom() + 0.1);
    } else if (event.key === '-') {
      this.setZoom(this.zoom() - 0.1);
    } else {
      return;
    }
    event.preventDefault();
  }

  /** Recorta el área visible y la devuelve como JPEG cuadrado. */
  async crop(): Promise<Blob> {
    const img = this.image()?.nativeElement;
    if (!img || !this.natural().width) throw new Error('La imagen aún no se cargó');
    const scale = this.scale();
    const sourceSize = this.viewportSize() / scale;
    const outputSize = Math.min(OUTPUT_SIZE, Math.round(sourceSize));

    const canvas = document.createElement('canvas');
    canvas.width = outputSize;
    canvas.height = outputSize;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      img,
      -this.offsetX() / scale,
      -this.offsetY() / scale,
      sourceSize,
      sourceSize,
      0,
      0,
      outputSize,
      outputSize,
    );
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo recortar'))), 'image/jpeg', 0.92),
    );
  }

  /** Zoom manteniendo centrado el punto que está en medio del cuadro. */
  private setZoom(value: number) {
    const next = Math.min(MAX_ZOOM, Math.max(1, value));
    const center = this.viewportSize() / 2;
    const ratio = next / this.zoom();
    this.zoom.set(next);
    this.moveTo(center - (center - this.offsetX()) * ratio, center - (center - this.offsetY()) * ratio);
  }

  /** Mueve la foto sin dejar huecos dentro del cuadro. */
  private moveTo(x: number, y: number) {
    const size = this.viewportSize();
    const width = this.natural().width * this.scale();
    const height = this.natural().height * this.scale();
    this.offsetX.set(Math.min(0, Math.max(size - width, x)));
    this.offsetY.set(Math.min(0, Math.max(size - height, y)));
  }
}
