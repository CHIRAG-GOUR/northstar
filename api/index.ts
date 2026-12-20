// Vercel function entry: every /api/* request is rewritten here (see vercel.json) and routed by Express.
import { createApp } from '../src/server/app.js';

export default createApp();
