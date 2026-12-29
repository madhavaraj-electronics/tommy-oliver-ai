import { handleAssistantStatus, type HandlerRequest, type HandlerResponse } from '../_assistantCore.js';

export default function handler(req: HandlerRequest, res: HandlerResponse) {
  handleAssistantStatus(req, res);
}
