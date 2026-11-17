import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon, IconName } from '../../../shared/icon/icon';

/** Inicio público. Por ahora con contenido de EJEMPLO (se conectará a la API en el módulo de torneos). */
@Component({
  selector: 'app-home',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  protected readonly stats = [
    { value: '12', label: 'Torneos' },
    { value: '148', label: 'Jugadores' },
    { value: '1.236', label: 'Promedio general' },
    { value: '17', label: 'Mayor serie' },
  ];

  protected readonly tournaments = [
    { name: 'Abierto de la Ciudad', city: 'Medellín', dates: '5 – 9 de diciembre', status: 'Inscripciones abiertas', kind: 'success' },
    { name: 'Copa Interclubes', city: 'Bogotá', dates: '14 – 18 de enero', status: 'Próximamente', kind: 'neutral' },
    { name: 'Torneo Relámpago', city: 'Cali', dates: '25 de noviembre', status: 'En curso', kind: 'warning' },
  ];

  protected readonly features: { icon: IconName; title: string; text: string }[] = [
    { icon: 'trophy', title: 'Cualquier formato', text: 'Eliminación directa, grupos con eliminación o todos contra todos, a la distancia que quieras.' },
    { icon: 'list', title: 'Resultados al instante', text: 'Carambolas, entradas, mayor serie y promedio de cada partida, publicados en cuanto terminan.' },
    { icon: 'users', title: 'Historial de jugadores', text: 'Busca a cualquier jugador por nombre o ciudad y revisa su rendimiento torneo a torneo.' },
  ];
}
