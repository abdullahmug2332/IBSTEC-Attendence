import 'server-only'

import { getServerSession, type AuthenticatedUser, type UserRole } from '@/lib/auth/session'

export class AuthorizationError extends Error {
  constructor(readonly status: 401 | 403, message: string) { super(message) }
}

export async function requireRole(...roles: UserRole[]): Promise<AuthenticatedUser> {
  const user = await getServerSession()
  if (!user) throw new AuthorizationError(401, 'Authentication is required.')
  if (!roles.includes(user.role)) throw new AuthorizationError(403, 'You are not authorized to perform this action.')
  return user
}
