import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Estado do player                                                    */
/* ------------------------------------------------------------------ */

export const LikeStatusSchema = z.enum(['LIKE', 'DISLIKE', 'INDIFFERENT']);
export type LikeStatus = z.infer<typeof LikeStatusSchema>;

export const TrackSchema = z.object({
  videoId: z.string(),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  coverUrl: z.string().nullable(),
  /** Duração total em segundos. */
  duration: z.number().nonnegative(),
});
export type Track = z.infer<typeof TrackSchema>;

export const PlayerStateSchema = z.object({
  /** `offline` quando o pear-desktop está fechado ou inacessível. */
  status: z.enum(['online', 'offline']),
  track: TrackSchema.nullable(),
  isPlaying: z.boolean(),
  /** Posição atual em segundos. */
  position: z.number().nonnegative(),
  /** Volume de 0 a 100. */
  volume: z.number().min(0).max(100),
  muted: z.boolean(),
  /** `null` quando a informação não está disponível. */
  like: LikeStatusSchema.nullable(),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const OFFLINE_STATE: PlayerState = Object.freeze({
  status: 'offline',
  track: null,
  isPlaying: false,
  position: 0,
  volume: 0,
  muted: false,
  like: null,
}) as PlayerState;

/* ------------------------------------------------------------------ */
/* Cliente → servidor                                                  */
/* ------------------------------------------------------------------ */

const commandBase = { type: z.literal('command') };

export const CommandMessageSchema = z.discriminatedUnion('action', [
  z.object({ ...commandBase, action: z.literal('togglePlay') }),
  z.object({ ...commandBase, action: z.literal('next') }),
  z.object({ ...commandBase, action: z.literal('previous') }),
  z.object({ ...commandBase, action: z.literal('like') }),
  z.object({
    ...commandBase,
    action: z.literal('seek'),
    /** Posição de destino em segundos. */
    value: z.number().finite().nonnegative(),
  }),
  z.object({
    ...commandBase,
    action: z.literal('volume'),
    /** Volume de 0 a 100. */
    value: z.number().finite().min(0).max(100),
  }),
]);
export type CommandMessage = z.infer<typeof CommandMessageSchema>;
export type CommandAction = CommandMessage['action'];

export const ClientMessageSchema = CommandMessageSchema;
export type ClientMessage = CommandMessage;

/* ------------------------------------------------------------------ */
/* Servidor → cliente                                                  */
/* ------------------------------------------------------------------ */

export const StateMessageSchema = z.object({
  type: z.literal('state'),
  payload: PlayerStateSchema,
});
export type StateMessage = z.infer<typeof StateMessageSchema>;

export const ErrorMessageSchema = z.object({
  type: z.literal('error'),
  message: z.string(),
});
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  StateMessageSchema,
  ErrorMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

function parseJson<T>(raw: string, schema: z.ZodType<T>): ParseResult<T> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'JSON inválido' };
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    return { ok: false, error: z.prettifyError(result.error) };
  }
  return { ok: true, data: result.data };
}

export const parseClientMessage = (raw: string): ParseResult<ClientMessage> =>
  parseJson(raw, ClientMessageSchema);

export const parseServerMessage = (raw: string): ParseResult<ServerMessage> =>
  parseJson(raw, ServerMessageSchema);

/** Nome do parâmetro de query usado para enviar o token ao abrir o WebSocket. */
export const TOKEN_QUERY_PARAM = 'token';
/** Caminho do WebSocket no servidor. */
export const WS_PATH = '/ws';
/** Código de fechamento usado quando o token é inválido (policy violation). */
export const WS_CLOSE_UNAUTHORIZED = 4401;
