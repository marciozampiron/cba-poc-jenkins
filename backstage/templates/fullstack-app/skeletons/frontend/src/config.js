// Valores vindos do formulario do Backstage. `dump` gera literais JS validos,
// entao aspas ou barras na descricao nao quebram o build.
export const APP_NAME = ${{ values.name | dump }};
export const APP_DESCRIPTION = ${{ values.description | dump }};
