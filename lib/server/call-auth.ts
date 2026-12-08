import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { cookies } from 'next/headers';
import { db, transaction } from './db';
import { ApiError, isAdmin } from './auth';
import { clientNetwork } from './login-attempts';
import {
  callUsernameSchema,
  callPasswordSchema,
  type CallActor,
} from '../call-center';

export const callCookie = 'jobx_call_session';
export const adminCallActor: CallActor = {
  id: null,
  username: 'admin',
  displayName: 'ადმინისტრატორი',
  role: 'admin',
  mustChangePassword: false,
};
export const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
export async function hashCallPassword(password: string) {
  const salt = randomBytes(24).toString('hex');
  return `scrypt1:${salt}:${(await derive(password, salt)).toString('hex')}`;
}
export async function verifyCallPassword(password: string, stored: string) {
  if (password.length > 128) return false;
  const [kind, salt, hash] = stored.split(':');
  const valid =
    kind === 'scrypt1' &&
    /^[a-f0-9]{48}$/.test(salt ?? '') &&
    /^[a-f0-9]{128}$/.test(hash ?? '');
  const supplied = await derive(password, valid ? salt : '0'.repeat(48));
  return !!valid && timingSafeEqual(supplied, Buffer.from(hash, 'hex'));
}
/* A temporary password the admin can read out or type: no look-alike characters
   (0/o, 1/l/i), e.g. "k7mp-w3qx". Login attempts are rate limited and it is changed
   on first sign-in. */
const readable = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newOperatorTempPassword() {
  const chars = [...randomBytes(8)].map((b) => readable[b % readable.length]);
  return chars.slice(0, 4).join('') + '-' + chars.slice(4).join('');
}
export async function recordCallLoginAttempt(
  network: string,
  username: string,
  scope = 'login',
) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error('Session protection is not configured');
  const keyed = (s: string) =>
    createHmac('sha256', secret).update(s).digest('hex');
  const net = keyed('call-network:' + scope + ':' + clientNetwork(network)),
    user = keyed('call-user:' + username);
  await transaction(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(917488)');
    await c.query(
      "DELETE FROM call_login_attempts WHERE created_at<now()-interval '5 minutes'",
    );
    const { rows } = await c.query<{
      network: number;
      username: number;
      total: number;
    }>(
      'SELECT count(*) FILTER(WHERE network_hash=$1)::int network,count(*) FILTER(WHERE username_hash=$2)::int username,count(*)::int total FROM call_login_attempts',
      [net, user],
    );
    // Generous on purpose: a person mistyping a few times never meets it; a script
    // guessing passwords does. Successful sign-ins and changes are not counted.
    if (
      rows[0].network >= 30 ||
      rows[0].username >= 15 ||
      rows[0].total >= 1000
    )
      throw new ApiError('ბევრი წარუმატებელი მცდელობაა. სცადეთ 5 წუთში.', 429);
    await c.query(
      'INSERT INTO call_login_attempts(network_hash,username_hash) VALUES($1,$2)',
      [net, user],
    );
  });
  return { net, user };
}

const actorColumns = `id,username,display_name AS "displayName",role,must_change_password AS "mustChangePassword"`;
export async function loginCallOperator(
  usernameInput: string,
  password: string,
  network: string,
): Promise<{ token: string; actor: CallActor }> {
  const normalized = usernameInput.trim().toLowerCase();
  const attempts = await recordCallLoginAttempt(
    network,
    normalized.slice(0, 64),
  );
  const parsed = callUsernameSchema.safeParse(normalized);
  return transaction(async (c) => {
    const row = parsed.success
      ? (
          await c.query(
            `SELECT ${actorColumns},password_hash,enabled FROM call_operators WHERE username=$1 FOR UPDATE`,
            [parsed.data],
          )
        ).rows[0]
      : null;
    const valid = await verifyCallPassword(
      password,
      row?.password_hash ?? 'invalid',
    );
    if (!row?.enabled || !valid)
      throw new ApiError('მომხმარებლის სახელი ან პაროლი არასწორია.', 401);
    await c.query('DELETE FROM call_operator_sessions WHERE expires_at<now()');
    const token = randomBytes(32).toString('hex');
    await c.query(
      "INSERT INTO call_operator_sessions(token_hash,operator_id,expires_at) VALUES($1,$2,now()+interval '14 days')",
      [digest(token), row.id],
    );
    await c.query('UPDATE call_operators SET last_login_at=now() WHERE id=$1', [
      row.id,
    ]);
    await c.query(
      'DELETE FROM call_login_attempts WHERE network_hash=$1 AND username_hash=$2',
      [attempts.net, attempts.user],
    );
    const actor: CallActor = {
      id: row.id,
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      mustChangePassword: row.mustChangePassword,
    };
    return { token, actor };
  });
}
export async function callOperatorIdentity(
  token: string | undefined,
): Promise<CallActor | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await db().query(
    `UPDATE call_operator_sessions s SET last_seen_at=now() FROM call_operators o WHERE s.operator_id=o.id AND s.token_hash=$1 AND s.expires_at>now() AND o.enabled RETURNING o.id,o.username,o.display_name AS "displayName",o.role,o.must_change_password AS "mustChangePassword"`,
    [digest(token)],
  );
  return rows[0] ?? null;
}
export async function currentCallOperator() {
  return callOperatorIdentity((await cookies()).get(callCookie)?.value);
}
export async function currentCallActor(): Promise<CallActor | null> {
  return (
    (await currentCallOperator()) ?? ((await isAdmin()) ? adminCallActor : null)
  );
}
export async function requireCallActor(opts?: {
  allowPasswordChange?: boolean;
  roles?: ReadonlyArray<CallActor['role']>;
}): Promise<CallActor> {
  const actor = await currentCallActor();
  if (!actor) throw new ApiError('ზარების სივრცეში შესვლა აუცილებელია.', 401);
  if (actor.mustChangePassword && !opts?.allowPasswordChange)
    throw new ApiError('პირველ შესვლაზე შეცვალეთ დროებითი პაროლი.', 403);
  if (opts?.roles && !opts.roles.includes(actor.role))
    throw new ApiError('ამ მოქმედებისთვის საკმარისი უფლება არ გაქვთ.', 403);
  return actor;
}
export async function setCallSession(token: string) {
  (await cookies()).set(callCookie, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure:
      process.env.NODE_ENV === 'production' ||
      process.env.APP_URL?.startsWith('https://') === true,
    path: '/',
    maxAge: 14 * 86400,
  });
}
export async function revokeCallSession(token: string | undefined) {
  if (token && /^[a-f0-9]{64}$/.test(token))
    await db().query('DELETE FROM call_operator_sessions WHERE token_hash=$1', [
      digest(token),
    ]);
}
export async function logoutCallOperator() {
  const store = await cookies();
  await revokeCallSession(store.get(callCookie)?.value);
  store.delete(callCookie);
}
export async function changeCallOperatorPassword(
  actor: CallActor,
  currentPassword: string,
  nextPassword: string,
  network: string,
): Promise<string> {
  if (actor.role === 'admin' || !actor.id)
    throw new ApiError('ადმინისტრატორის პაროლი აქ არ იცვლება.', 403);
  callPasswordSchema.parse(nextPassword);
  const attempts = await recordCallLoginAttempt(
    network,
    actor.username,
    'password',
  );
  const hash = await hashCallPassword(nextPassword);
  return transaction(async (c) => {
    const row = (
      await c.query('SELECT * FROM call_operators WHERE id=$1 FOR UPDATE', [
        actor.id,
      ])
    ).rows[0];
    if (
      !row?.enabled ||
      (!row.must_change_password &&
        !(await verifyCallPassword(currentPassword, row.password_hash)))
    )
      throw new ApiError('მიმდინარე პაროლი არასწორია.', 401);
    if (await verifyCallPassword(nextPassword, row.password_hash))
      throw new ApiError('ახალი პაროლი ძველისგან უნდა განსხვავდებოდეს.');
    await c.query(
      'UPDATE call_operators SET password_hash=$2,must_change_password=false,password_changed_at=now(),version=version+1,updated_at=now() WHERE id=$1',
      [actor.id, hash],
    );
    await c.query('DELETE FROM call_operator_sessions WHERE operator_id=$1', [
      actor.id,
    ]);
    const token = randomBytes(32).toString('hex');
    await c.query(
      "INSERT INTO call_operator_sessions(token_hash,operator_id,expires_at) VALUES($1,$2,now()+interval '14 days')",
      [digest(token), actor.id],
    );
    await c.query(
      'DELETE FROM call_login_attempts WHERE network_hash=$1 AND username_hash=$2',
      [attempts.net, attempts.user],
    );
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES('call_operator.password_changed',$1,$2)",
      ['call:' + actor.id, { operatorId: actor.id }],
    );
    return token;
  });
}
