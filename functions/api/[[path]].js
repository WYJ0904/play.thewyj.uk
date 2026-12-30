// Pages invokes this binding only on /api/*, including WebSocket upgrades.
export const onRequest = ({ request, env }) => env.ROUND.fetch(request);
