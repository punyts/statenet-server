import { CallRefused, jsonOf } from '@punyts/statenet/edge';
import type { Audio, EdgeSpeaker, EdgeTranscriber, ProviderAccess, TranscriptLine } from '@punyts/statenet/edge';

/**
 * Deepgram's pre-recorded transcription: the sound is posted to `/v1/listen` (nova-3, smart formatting, utterances), and
 * each utterance is a line; without utterances the whole transcript is one
 */
export const deepgram: EdgeTranscriber = {
    name: 'deepgram',
    async transcribe(audio, options, access) {
        const query = new URLSearchParams({ model: 'nova-3', smart_format: 'true', utterances: 'true', ...(options.language !== undefined && { language: options.language }) });
        const answer = jsonOf(
            await access.call({ method: 'POST', url: `/v1/listen?${query}`, headers: { Authorization: `Token ${access.secret('key')}`, 'Content-Type': audio.contentType }, body: audio.bytes }),
            'Deepgram'
        ) as { results?: { utterances?: Array<{ transcript?: string; start?: number }>; channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> } };
        const utterances = answer.results?.utterances ?? [];
        if (utterances.length > 0) return utterances.filter((each) => typeof each.transcript === 'string').map((each): TranscriptLine => ({ text: each.transcript as string, ...(typeof each.start === 'number' && { start: each.start }) }));
        const whole = answer.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';
        return whole.trim() === '' ? [] : [{ text: whole, start: 0 }];
    }
};

/** A premade ElevenLabs voice, used when neither the app nor the connection names one */
export const DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM';

const optional = (access: ProviderAccess, name: string): string | undefined => {
    try {
        return access.secret(name);
    } catch {
        return undefined;
    }
};

/**
 * ElevenLabs' text to speech: the text is spoken by the app's voice, the connection's named secret `voice`, or a
 * premade one, as 32 kbps MP3 (a phone line's quality, and small enough to fetch)
 */
export const elevenLabs: EdgeSpeaker = {
    name: 'elevenlabs',
    async speak(text, options, access): Promise<Audio> {
        const voice = options.voice ?? optional(access, 'voice') ?? DEFAULT_VOICE;
        if (!/^[A-Za-z0-9]{10,40}$/.test(voice)) throw new CallRefused('ElevenLabs: that is not a voice id.');
        const answer = await access.call({
            method: 'POST',
            url: `/v1/text-to-speech/${voice}?output_format=mp3_22050_32`,
            headers: { 'xi-api-key': access.secret('key'), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
            body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' })
        });
        if (answer.status !== 200) throw new CallRefused(`ElevenLabs: the provider answered ${answer.status}.`);
        return { bytes: answer.bytes, contentType: 'audio/mpeg' };
    }
};
