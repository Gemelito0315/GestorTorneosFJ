// Producción (ng build). La API se sirve en el mismo dominio bajo /api
// (detrás de un proxy inverso). Cámbialo si la API vive en otro dominio.
export const environment = {
  production: true,
  apiUrl: '/api',
};
