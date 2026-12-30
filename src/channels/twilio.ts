import { createHmac, timingSafeEqual } from 'node:crypto';
import { CallRefused, jsonOf } from '@punyts/statenet/edge';
import type { Audio, CallEvent, ChannelEvent, DeliveryState, EdgeCall, EdgeChannel, HookReply, HookVerifier, InboundRequest, ListenOptions, ProviderAccess } from '@punyts/statenet/edge';

/** The account's REST path and its Basic sign-in, from the connection's named secrets accountSid and authToken */
function account(access: ProviderAccess): { readonly path: string; readonly headers: Record<string, string> } {
    const sid = access.secret('accountSid');
    if (!/^AC[0-9a-fA-F]{32}$/.test(sid)) throw new CallRefused('The named secret accountSid is not a Twilio account SID.');
    return { path: `/Accounts/${sid}`, headers: { Authorization: `Basic ${Buffer.from(`${sid}:${access.secret('authToken')}`).toString('base64')}` } };
}

/** A form's fields: a body the hook read as a form is already its fields */
const fieldsOf = (body: unknown): Record<string, string> => (body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, string>) : {});

/** The form fields of an inbound request's raw body */
const formOf = (request: InboundRequest): Record<string, string> => (/x-www-form-urlencoded/i.test(request.headers['content-type'] ?? '') ? Object.fromEntries(new URLSearchParams(request.body.toString('utf8'))) : {});

/**
 * Twilio's signature (`X-Twilio-Signature`): base64 HMAC-SHA1, keyed by the auth token (the hook's secret), of the URL
 * Twilio posted to followed by each form field's name and value, sorted by name
 */
export const twilioVerifier: HookVerifier = {
    name: 'twilio',
    verify(request, secret) {
        const given = request.headers['x-twilio-signature'];
        if (secret === undefined || given === undefined) return false;
        const form = formOf(request);
        const signed = request.url + Object.keys(form).sort().map((name) => name + form[name]).join('');
        const expected = Buffer.from(createHmac('sha1', secret).update(signed).digest('base64'));
        const actual = Buffer.from(given.trim());
        return expected.length === actual.length && timingSafeEqual(expected, actual);
    }
};

/** Twilio's message status as a delivery state */
export function deliveryState(status: string | undefined): DeliveryState | undefined {
    switch (status) {
        case 'accepted':
        case 'scheduled':
        case 'queued':
        case 'sending':
            return 'queued';
        case 'sent':
            return 'sent';
        case 'delivered':
            return 'delivered';
        case 'read':
            return 'read';
        case 'undelivered':
        case 'failed':
        case 'canceled':
            return 'failed';
        default:
            return undefined;
    }
}

const EMPTY_TWIML: HookReply = { contentType: 'text/xml; charset=utf-8', body: '<?xml version="1.0" encoding="UTF-8"?><Response></Response>' };

/** Texts through Twilio's Messages API: sent from the named secret `from`, reported to the channel hook */
export const twilioSms: EdgeChannel = {
    name: 'twilio-sms',
    channel: 'sms',
    verifier: twilioVerifier,
    async send(message, access) {
        const { path, headers } = account(access);
        const form = new URLSearchParams({ To: message.to, From: access.secret('from'), Body: message.body });
        if (message.reportUrl !== undefined) form.set('StatusCallback', message.reportUrl);
        const answer = jsonOf(await access.call({ method: 'POST', url: `${path}/Messages.json`, headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() }), 'Twilio texts') as { sid?: unknown; status?: unknown };
        if (typeof answer.sid !== 'string') throw new CallRefused('Twilio texts: the answer has no message id.');
        return { providerId: answer.sid, state: deliveryState(typeof answer.status === 'string' ? answer.status : undefined) ?? 'queued' };
    },
    async receive(body) {
        const form = fieldsOf(body);
        const id = form['MessageSid'] ?? form['SmsSid'];
        if (id === undefined) return { events: [] };
        const status = form['MessageStatus'] ?? form['SmsStatus'];
        if (status !== undefined && status !== 'received') {
            const state = deliveryState(status);
            return { events: state === undefined ? [] : [{ kind: 'report', providerId: id, state }] };
        }
        if (form['From'] === undefined || form['To'] === undefined) return { events: [] };
        const event: ChannelEvent = { kind: 'message', providerId: id, from: form['From'], to: form['To'], body: form['Body'] ?? '', sentAt: new Date().toISOString() };
        return { events: [event] };
    },
    reply: () => EMPTY_TWIML
};

/** Text for XML: its markup characters escaped */
const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The hook's URL with `listen=1`: the action of a recording that listens again */
function listenUrl(hookUrl: string): string {
    const url = new URL(hookUrl);
    url.searchParams.set('listen', '1');
    return url.toString();
}

/** TwiML that records what is said, posting the recording to the hook, then listens again */
const recordTwiml = (options: ListenOptions): string =>
    `<Record maxLength="${options.maxSeconds}" timeout="3" playBeep="false" trim="trim-silence" action="${xml(listenUrl(options.hookUrl))}" recordingStatusCallback="${xml(options.hookUrl)}" recordingStatusCallbackEvent="completed"/>`;

/** TwiML that keeps a call waiting for the app: a minute of silence, then the hook again */
const holdTwiml = (hookUrl: string | undefined): string => `<Pause length="60"/>${hookUrl === undefined ? '' : `<Redirect method="POST">${xml(hookUrl)}</Redirect>`}`;

const twiml = (verbs: string): string => `<?xml version="1.0" encoding="UTF-8"?><Response>${verbs}</Response>`;

const ENDED = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);

/**
 * Calls through Twilio Voice: the number's voice webhook and status callback are the channel hook. A call that rings
 * is held (silence, then the hook again) until the app plays, listens or hangs up; each step replaces the call's TwiML
 * through the Calls API. Listening records up to `maxSeconds` at a time; each recording is posted to the hook and its
 * sound fetched as MP3
 */
export const twilioVoice: EdgeCall = {
    name: 'twilio-voice',
    verifier: twilioVerifier,
    async receive(body) {
        const form = fieldsOf(body);
        const call = form['CallSid'];
        if (call === undefined) return [];
        const at = new Date().toISOString();
        if (form['RecordingStatus'] !== undefined) {
            return form['RecordingStatus'] === 'completed' && form['RecordingSid'] !== undefined ? [{ kind: 'heard', providerId: call, recording: form['RecordingSid'], at }] : [];
        }
        if (form['RecordingUrl'] !== undefined) return [];
        const status = form['CallStatus'] ?? '';
        if (ENDED.has(status)) return [{ kind: 'ended', providerId: call, at }];
        if (status === 'ringing' && form['From'] !== undefined && form['To'] !== undefined) {
            const event: CallEvent = { kind: 'ringing', providerId: call, from: form['From'], to: form['To'], at };
            return [event];
        }
        return [];
    },
    reply(request) {
        const form = formOf(request);
        if (form['RecordingStatus'] !== undefined || ENDED.has(form['CallStatus'] ?? '') || form['CallSid'] === undefined) return { contentType: 'text/xml; charset=utf-8', body: twiml('') };
        const url = new URL(request.url);
        // A recording's action: listen again, at the hook without the listen mark
        if (url.searchParams.get('listen') === '1') {
            url.searchParams.delete('listen');
            return { contentType: 'text/xml; charset=utf-8', body: twiml(recordTwiml({ hookUrl: url.toString(), maxSeconds: 30 })) };
        }
        return { contentType: 'text/xml; charset=utf-8', body: twiml(holdTwiml(request.url)) };
    },
    async answer(call, access) {
        await update(access, call, { Twiml: twiml(holdTwiml(access.hookUrl())) });
    },
    async play(call, audioUrl, access, listen) {
        await update(access, call, { Twiml: twiml(`<Play>${xml(audioUrl)}</Play>${listen === undefined ? holdTwiml(access.hookUrl()) : recordTwiml(listen)}`) });
    },
    async listen(call, options, access) {
        await update(access, call, { Twiml: twiml(recordTwiml(options)) });
    },
    async audio(recording, access): Promise<Audio> {
        if (!/^RE[0-9a-fA-F]{32}$/.test(recording)) throw new CallRefused('Twilio calls: that is not a recording.');
        const { path, headers } = account(access);
        const answer = await access.call({ method: 'GET', url: `${path}/Recordings/${recording}.mp3`, headers });
        if (answer.status !== 200) throw new CallRefused(`Twilio calls: the recording answered ${answer.status}.`);
        return { bytes: answer.bytes, contentType: 'audio/mpeg' };
    },
    async hangUp(call, access) {
        await update(access, call, { Status: 'completed' });
    }
};

/** Changes a live call: its TwiML, or its status */
async function update(access: ProviderAccess, call: string, fields: Record<string, string>): Promise<void> {
    if (!/^CA[0-9a-fA-F]{32}$/.test(call)) throw new CallRefused('Twilio calls: that is not a call.');
    const { path, headers } = account(access);
    jsonOf(await access.call({ method: 'POST', url: `${path}/Calls/${call}.json`, headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }), 'Twilio calls');
}
