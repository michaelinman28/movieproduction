// swagger-ui-dist ships no types; this page only needs the one call.
declare module 'swagger-ui-dist/swagger-ui-es-bundle.js' {
  const SwaggerUIBundle: (options: { url: string; dom_id: string; persistAuthorization?: boolean }) => unknown;
  export default SwaggerUIBundle;
}
