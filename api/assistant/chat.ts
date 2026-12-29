import { handleAssistantChat, type HandlerRequest, type HandlerResponse } from '../_assistantCore.js';

export default async function handler(req: HandlerRequest, res: HandlerResponse) {
  await handleAssistantChat(req, res);
}
