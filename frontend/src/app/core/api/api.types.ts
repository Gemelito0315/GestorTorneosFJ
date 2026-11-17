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
