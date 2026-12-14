import asyncio
import json
import sys
from edge_tts import Communicate
from edge_tts.exceptions import NoAudioReceived

async def synthesize(request):
    communicate = Communicate(
        request['text'],
        voice=request['voice'],
        rate=request['rate'],
        volume='+0%',
        pitch='+0Hz',
    )
    chunks = []
    async for chunk in communicate.stream():
        if chunk['type'] == 'audio' and chunk.get('data'):
            chunks.append(chunk['data'])
    audio = b''.join(chunks)
    if not audio:
        raise NoAudioReceived('No audio was received.')
    return audio

async def main():
    request = json.loads(sys.stdin.buffer.read())
    for attempt in range(3):
        try:
            audio = await synthesize(request)
            sys.stdout.buffer.write(audio)
            return
        except NoAudioReceived as error:
            if attempt == 2:
                print(f'NoAudioReceived after 3 attempts: {error}', file=sys.stderr)
                sys.exit(1)
            await asyncio.sleep(0.5 * (attempt + 1))

asyncio.run(main())
