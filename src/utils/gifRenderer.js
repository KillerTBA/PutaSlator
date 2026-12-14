/**
 * 🎬 GIF Renderer Utility (FFmpeg Version)
 * 
 * Captures frames from Puppeteer and creates animated GIFs using FFmpeg.
 * This avoids external JS dependencies like gifencoder which are hard to install.
 */

const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const { Readable } = require('stream');

class GifRenderer {
    /**
     * Create a GIF from a Puppeteer page
     * @param {Object} page - Puppeteer page instance
     * @param {Object} options - { width, height, frames, fps, quality }
     * @returns {Promise<Buffer>} - Animated GIF buffer
     */
    static async capture(page, options = {}) {
        const {
            width = 500,
            height = 280,
            frames = 20,
            fps = 10
        } = options;

        console.log(`[GifRenderer] Starting capture: ${width}x${height}, ${frames} frames @ ${fps}fps`);

        try {
            // Spawn FFmpeg process
            const ffmpegArgs = [
                '-f', 'image2pipe',    // Input format: pipe of images
                '-vcodec', 'png',      // Input codec: PNG
                '-r', fps.toString(),  // Input framerate
                '-i', '-',             // Input: stdin
                '-vf', `fps=${fps},scale=${width}:${height}:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`, // Filters for high quality GIF
                '-f', 'gif',           // Output format
                '-'                    // Output: stdout
            ];

            const ffmpeg = spawn(ffmpegPath, ffmpegArgs);

            // Collect output
            const chunks = [];
            ffmpeg.stdout.on('data', (chunk) => chunks.push(chunk));

            // Handle errors
            ffmpeg.stderr.on('data', (data) => {
                // FFmpeg logs to stderr, useful for debugging but spammy
                // console.log(`[FFmpeg] ${data.toString()}`);
            });

            const resultPromise = new Promise((resolve, reject) => {
                ffmpeg.on('close', (code) => {
                    if (code === 0) {
                        resolve(Buffer.concat(chunks));
                    } else {
                        reject(new Error(`FFmpeg exited with code ${code}`));
                    }
                });
                ffmpeg.on('error', reject);
            });

            // Capture frames and write to FFmpeg stdin
            for (let i = 0; i < frames; i++) {
                // Capture screenshot as buffer
                const buffer = await page.screenshot({
                    type: 'png',
                    omitBackground: true
                });

                // Write to ffmpeg stdin
                if (ffmpeg.stdin.writable) {
                    ffmpeg.stdin.write(buffer);
                }

                // Log progress
                if (i % 5 === 0) console.log(`[GifRenderer] Captured frame ${i + 1}/${frames}`);

                // Wait for next frame
                // We capture in real-timeish, but Puppeteer animations might need delay
                await new Promise(r => setTimeout(r, 1000 / fps));
            }

            // End input stream
            ffmpeg.stdin.end();

            const buffer = await resultPromise;
            console.log(`[GifRenderer] GIF generated: ${(buffer.length / 1024).toFixed(2)} KB`);

            return buffer;

        } catch (error) {
            console.error('[GifRenderer] Error:', error);
            throw error;
        }
    }
}

module.exports = GifRenderer;
