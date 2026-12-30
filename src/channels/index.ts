import type { CommunicationAdapters } from '@punyts/statenet/edge';
import { gmail } from './gmail.js';
import { jmap } from './jmap.js';
import { deepgram, elevenLabs } from './speech.js';
import { twilioSms, twilioVoice } from './twilio.js';

export { gmail } from './gmail.js';
export { jmap } from './jmap.js';
export { mailTokenVerifier } from './mailToken.js';
export { deepgram, elevenLabs } from './speech.js';
export { twilioSms, twilioVerifier, twilioVoice } from './twilio.js';

/**
 * The outside channels statenet-server installs (docs/design/communication.md, Ports): email through Gmail and JMAP,
 * texts and calls through Twilio, transcripts through Deepgram and speech through ElevenLabs. Each serves the
 * connections taken from the template of its name; their credentials are those connections'
 */
export function communicationAdapters(): CommunicationAdapters {
    return { channels: [gmail, jmap, twilioSms], calls: [twilioVoice], transcribers: [deepgram], speakers: [elevenLabs] };
}
