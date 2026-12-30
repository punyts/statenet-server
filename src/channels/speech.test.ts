import { testAccess } from '../testing/providerAccess.js';
import { DEFAULT_VOICE, deepgram, elevenLabs } from './speech.js';

describe('deepgram', () => {
    it('should post the sound with its key and read each utterance as a line', async () => {
        // Arrange
        const recorded = { metadata: { request_id: 'r1' }, results: { channels: [{ alternatives: [{ transcript: 'Hello there. I need a table.' }] }], utterances: [{ start: 0.1, end: 1, transcript: 'Hello there.' }, { start: 1.4, end: 2.6, transcript: 'I need a table.' }] } };
        const access = testAccess({ baseUrl: 'https://api.deepgram.com', secrets: { key: 'dg-key' }, answers: [{ json: recorded }] });

        // Act
        const lines = await deepgram.transcribe({ bytes: Buffer.from('ID3'), contentType: 'audio/mpeg' }, { language: 'en' }, access);

        // Assert
        const request = access.requests[0]!;
        expect(request.url).toBe('/v1/listen?model=nova-3&smart_format=true&utterances=true&language=en');
        expect(request.headers).toMatchObject({ Authorization: 'Token dg-key', 'Content-Type': 'audio/mpeg' });
        expect(request.body).toEqual(Buffer.from('ID3'));
        expect(lines).toEqual([{ text: 'Hello there.', start: 0.1 }, { text: 'I need a table.', start: 1.4 }]);
    });

    it('should read the whole transcript as one line without utterances, and none for silence', async () => {
        // Arrange
        const whole = { results: { channels: [{ alternatives: [{ transcript: 'Yes.' }] }] } };
        const silent = { results: { channels: [{ alternatives: [{ transcript: '' }] }] } };
        const access = testAccess({ baseUrl: 'https://api.deepgram.com', secrets: { key: 'dg-key' }, answers: [{ json: whole }, { json: silent }] });
        const audio = { bytes: Buffer.from('ID3'), contentType: 'audio/mpeg' };

        // Act
        const one = await deepgram.transcribe(audio, {}, access);
        const none = await deepgram.transcribe(audio, {}, access);

        // Assert
        expect(one).toEqual([{ text: 'Yes.', start: 0 }]);
        expect(none).toEqual([]);
    });
});

describe('elevenLabs', () => {
    it("should speak with the connection's voice, or the premade one, as MP3", async () => {
        // Arrange
        const sound = { bytes: Buffer.from('ID3-sound'), contentType: 'audio/mpeg' };
        const named = testAccess({ baseUrl: 'https://api.elevenlabs.io', secrets: { key: 'el-key', voice: 'pNInz6obpgDQGcFmaJgB' }, answers: [sound] });
        const plain = testAccess({ baseUrl: 'https://api.elevenlabs.io', secrets: { key: 'el-key' }, answers: [sound] });

        // Act
        const audio = await elevenLabs.speak('Your table is ready.', {}, named);
        await elevenLabs.speak('Hello.', {}, plain);

        // Assert
        const request = named.requests[0]!;
        expect(request.url).toBe('/v1/text-to-speech/pNInz6obpgDQGcFmaJgB?output_format=mp3_22050_32');
        expect(request.headers?.['xi-api-key']).toBe('el-key');
        expect(JSON.parse(String(request.body))).toEqual({ text: 'Your table is ready.', model_id: 'eleven_multilingual_v2' });
        expect(audio).toEqual({ bytes: Buffer.from('ID3-sound'), contentType: 'audio/mpeg' });
        expect(plain.requests[0]?.url).toBe(`/v1/text-to-speech/${DEFAULT_VOICE}?output_format=mp3_22050_32`);
    });

    it('should refuse a voice that is not an id and a failed answer by its status', async () => {
        // Arrange
        const access = testAccess({ baseUrl: 'https://api.elevenlabs.io', secrets: { key: 'el-key' }, answers: [{ status: 401, json: { detail: 'secret detail' } }] });

        // Act
        const badVoice = elevenLabs.speak('Hi', { voice: '../x' }, access);
        const refused = elevenLabs.speak('Hi', {}, access);

        // Assert
        await expect(badVoice).rejects.toThrow('not a voice id');
        await expect(refused).rejects.toThrow('ElevenLabs: the provider answered 401.');
    });
});
