import { createHmac } from 'node:crypto';
import { testAccess } from '../testing/providerAccess.js';
import { deliveryState, twilioSms, twilioVerifier, twilioVoice } from './twilio.js';

const SID = 'AC' + '0123456789abcdef'.repeat(2);
const CALL = 'CA' + 'fedcba9876543210'.repeat(2);
const RECORDING = 'RE' + '00112233445566778899aabbccddeeff';
const secrets = { accountSid: SID, authToken: 'auth-token', from: '+15550001111' };
const form = (fields: Record<string, string>): Buffer => Buffer.from(new URLSearchParams(fields).toString());
const formHeaders = { 'content-type': 'application/x-www-form-urlencoded' };

describe('twilioVerifier', () => {
    it("should accept Twilio's signature of the URL and sorted fields, and refuse another", () => {
        // Arrange
        const url = 'https://edge.example/hooks/habc?token=t';
        const fields = { To: '+15550001111', From: '+15552223333', Body: 'hi', MessageSid: 'SM1' };
        const signed = url + 'Bodyhi' + 'From+15552223333' + 'MessageSidSM1' + 'To+15550001111';
        const signature = createHmac('sha1', 'auth-token').update(signed).digest('base64');
        const request = (given: string) => ({ method: 'POST', url, headers: { ...formHeaders, 'x-twilio-signature': given }, body: form(fields) });

        // Act
        const good = twilioVerifier.verify(request(signature), 'auth-token');
        const bad = twilioVerifier.verify(request(signature.replace(/^./, signature[0] === 'A' ? 'B' : 'A')), 'auth-token');
        const unset = twilioVerifier.verify(request(signature), undefined);

        // Assert
        expect(good).toBe(true);
        expect(bad).toBe(false);
        expect(unset).toBe(false);
    });
});

describe('twilioSms', () => {
    it('should post the text as a form with Basic sign-in and the status callback, and read its sid and status', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets, answers: [{ status: 201, json: { sid: 'SM123', status: 'queued' } }] });

        // Act
        const sent = await twilioSms.send({ to: '+15552223333', body: 'Your table is ready', reportUrl: 'https://edge.example/hooks/h1' }, access);

        // Assert
        const request = access.requests[0]!;
        expect(sent).toEqual({ providerId: 'SM123', state: 'queued' });
        expect(request.method).toBe('POST');
        expect(request.url).toBe(`/Accounts/${SID}/Messages.json`);
        expect(request.headers?.['Authorization']).toBe(`Basic ${Buffer.from(`${SID}:auth-token`).toString('base64')}`);
        expect(Object.fromEntries(new URLSearchParams(String(request.body)))).toEqual({ To: '+15552223333', From: '+15550001111', Body: 'Your table is ready', StatusCallback: 'https://edge.example/hooks/h1' });
    });

    it('should read an inbound text as a message and a status callback as a report', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets, answers: [] });
        const inbound = { MessageSid: 'SM9', SmsStatus: 'received', From: '+15552223333', To: '+15550001111', Body: 'Yes please', AccountSid: SID };
        const status = { MessageSid: 'SM123', MessageStatus: 'delivered', AccountSid: SID };

        // Act
        const message = await twilioSms.receive(inbound, access);
        const report = await twilioSms.receive(status, access);
        const reply = twilioSms.reply!({ method: 'POST', url: 'https://edge.example/hooks/h1', headers: formHeaders, body: form(inbound) });

        // Assert
        expect(message.events).toMatchObject([{ kind: 'message', providerId: 'SM9', from: '+15552223333', to: '+15550001111', body: 'Yes please' }]);
        expect(report).toEqual({ events: [{ kind: 'report', providerId: 'SM123', state: 'delivered' }] });
        expect(reply).toMatchObject({ contentType: expect.stringContaining('text/xml'), body: expect.stringContaining('<Response></Response>') });
        expect(['accepted', 'sent', 'read', 'undelivered', 'other'].map(deliveryState)).toEqual(['queued', 'sent', 'read', 'failed', undefined]);
    });

    it('should refuse an account sid that is not one, before any call', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets: { ...secrets, accountSid: 'nope' }, answers: [] });

        // Act
        const sending = twilioSms.send({ to: '+1555', body: 'x' }, access);

        // Assert
        await expect(sending).rejects.toThrow('accountSid');
        expect(access.requests).toHaveLength(0);
    });
});

describe('twilioVoice', () => {
    const hookUrl = 'https://edge.example/hooks/hv?token=t';

    it('should read ringing, a completed recording and the end of a call, and hold a ringing call', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets, answers: [] });
        const ringing = { CallSid: CALL, CallStatus: 'ringing', From: '+15552223333', To: '+15550001111', Direction: 'inbound' };
        const recorded = { CallSid: CALL, RecordingSid: RECORDING, RecordingStatus: 'completed', RecordingDuration: '4' };
        const action = { CallSid: CALL, RecordingUrl: 'https://api.twilio.com/x', CallStatus: 'in-progress' };
        const ended = { CallSid: CALL, CallStatus: 'completed', CallDuration: '30' };

        // Act
        const events = [...(await twilioVoice.receive(ringing, access)), ...(await twilioVoice.receive(recorded, access)), ...(await twilioVoice.receive(action, access)), ...(await twilioVoice.receive(ended, access))];
        const held = twilioVoice.reply!({ method: 'POST', url: hookUrl, headers: formHeaders, body: form(ringing) });
        const again = twilioVoice.reply!({ method: 'POST', url: `${hookUrl}&listen=1`, headers: formHeaders, body: form(action) });

        // Assert
        expect(events.map((each) => each.kind)).toEqual(['ringing', 'heard', 'ended']);
        expect(events[1]).toMatchObject({ providerId: CALL, recording: RECORDING });
        expect(held?.body).toContain('<Pause length="60"/><Redirect method="POST">https://edge.example/hooks/hv?token=t</Redirect>');
        expect(again?.body).toContain('<Record maxLength="30"');
        expect(again?.body).toContain('action="https://edge.example/hooks/hv?token=t&amp;listen=1"');
    });

    it('should play then listen, hang up through the Calls API, and fetch a recording as MP3', async () => {
        // Arrange
        const ok = { json: { sid: CALL } };
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets, hookUrl, answers: [ok, ok, { bytes: Buffer.from('ID3'), contentType: 'audio/mpeg' }] });

        // Act
        await twilioVoice.play(CALL, 'https://edge.example/channels/audio/tok', access, { hookUrl, maxSeconds: 20 });
        await twilioVoice.hangUp(CALL, access);
        const audio = await twilioVoice.audio(RECORDING, access);

        // Assert
        const [play, hangUp, fetched] = access.requests;
        expect(play?.url).toBe(`/Accounts/${SID}/Calls/${CALL}.json`);
        const twiml = new URLSearchParams(String(play?.body)).get('Twiml') ?? '';
        expect(twiml).toContain('<Play>https://edge.example/channels/audio/tok</Play><Record maxLength="20"');
        expect(new URLSearchParams(String(hangUp?.body)).get('Status')).toBe('completed');
        expect(fetched?.url).toBe(`/Accounts/${SID}/Recordings/${RECORDING}.mp3`);
        expect(audio).toEqual({ bytes: Buffer.from('ID3'), contentType: 'audio/mpeg' });
    });

    it('should refuse a call id that is not one', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.twilio.com/2010-04-01', secrets, answers: [] });

        // Act
        const hanging = twilioVoice.hangUp('CA../../x', access);

        // Assert
        await expect(hanging).rejects.toThrow('not a call');
        expect(access.requests).toHaveLength(0);
    });
});
