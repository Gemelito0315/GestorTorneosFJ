// Tipos compartidos con el backend (ver backend/src/auth y backend/src/users).

export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'PLAYER';

export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  playerId: number | null;
}

export interface LoginResponse {
  accessToken: string;
  expiresIn: string;
  user: AuthUser;
}

/** Formato único de error de la API (AllExceptionsFilter del backend). */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  code: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}

export interface AdminUser {
  id: number;
  email: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedAdmin extends AdminUser {
  temporaryPassword: string;
}

// ─────────────── Jugadores ───────────────

/** Respuesta paginada estándar de la API. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Perfil público (nunca trae email ni datos de cuenta). */
export interface PublicPlayer {
  id: number;
  name: string;
  city: string;
  photoUrl: string | null;
}

export interface PlayerAccount {
  userId: number;
  email: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface AdminPlayer extends PublicPlayer {
  account: PlayerAccount | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerWithPassword {
  player: AdminPlayer;
  temporaryPassword?: string;
}

export interface City {
  name: string;
  count: number;
}
