import { randomInt } from 'node:crypto';

export const BCRYPT_ROUNDS = 12;

/** bcrypt solo usa los primeros 72 bytes de la contraseña. */
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_LENGTH = 10;

/** Al menos una minúscula, una mayúscula y un número. */
export const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

export const PASSWORD_RULES_MESSAGE = `La contraseña debe tener entre ${PASSWORD_MIN_LENGTH} y ${PASSWORD_MAX_BYTES} caracteres e incluir al menos una mayúscula, una minúscula y un número`;

const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const ALL = LOWER + UPPER + DIGITS;

const pick = (chars: string) => chars[randomInt(chars.length)];

/**
 * Contraseña temporal aleatoria (criptográficamente segura) que cumple las reglas.
 * Evita caracteres ambiguos (0/O, 1/l/I) para que sea fácil de dictar.
 */
export function generateTemporaryPassword(length = 14): string {
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  while (chars.length < length) chars.push(pick(ALL));
  // Mezcla Fisher–Yates
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
