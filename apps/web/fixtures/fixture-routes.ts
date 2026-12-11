export function answerRequest(pathname: string): Response {
  if (pathname === '/health') {
    return Response.json({ ok: true })
  }
  const body = {
    error: {
      code: 'not_found',
      message: 'The resource was not found.',
    },
  }
  return Response.json(body, { status: 404 })
}
