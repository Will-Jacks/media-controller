import { z } from 'zod';

import { PlayerStateSchema } from './protocol.js';

/**
 * Protocolo entre o servidor e a extensão do navegador (endpoint /extension).
 * A extensão roda no mesmo PC e controla a aba do music.youtube.com.
 */

export const EXTENSION_WS_PATH = '/extension';

/** Estado lido da aba. `status` é decidido pelo servidor. */
export const TabStateSchema = PlayerStateSchema.omit({ status: true });
export type TabState = z.infer<typeof TabStateSchema>;

export const ExtensionActionSchema = z.enum([
  'play',
  'pause',
  'togglePlay',
  'next',
  'previous',
  'seek',
  'volume',
  'like',
]);
export type ExtensionAction = z.infer<typeof ExtensionActionSchema>;

/** Servidor → extensão. */
export const ExtensionCommandSchema = z.object({
  type: z.literal('command'),
  id: z.number().int(),
  action: ExtensionActionSchema,
  value: z.number().finite().optional(),
});
export type ExtensionCommand = z.infer<typeof ExtensionCommandSchema>;

/** Extensão → servidor. */
export const ExtensionMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.string() }),
  z.object({ type: z.literal('ping') }),
  /** `payload: null` quando não há aba do YouTube Music aberta. */
  z.object({ type: z.literal('state'), payload: TabStateSchema.nullable() }),
  z.object({
    type: z.literal('ack'),
    id: z.number().int(),
    ok: z.boolean(),
    error: z.string().optional(),
  }),
]);
export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;
