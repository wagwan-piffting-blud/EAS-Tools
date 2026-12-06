import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const voicesDir = path.join(root, 'assets/wasm_tts_voices/spfy/voices');
const manifest = JSON.parse(fs.readFileSync(path.join(voicesDir, 'manifest.json'), 'utf8'));
const LFS_POINTER = Buffer.from('version https://git-lfs');

const files = manifest.voices.flatMap((voice) => [
    ...voice.files,
    ...((voice.bank16 && voice.bank16.files) || []),
    ...((voice.s2m && voice.s2m.files) || []),
].map((file) => ({ voice, file })));

function partPaths(voice, file) {
    return file.parts.map((part) => path.join(voicesDir, voice.dir, part));
}

function isLfsPointer(p) {
    const fd = fs.openSync(p, 'r');
    try {
        const head = Buffer.alloc(LFS_POINTER.length);
        fs.readSync(fd, head, 0, head.length, 0);
        return head.equals(LFS_POINTER);
    } finally {
        fs.closeSync(fd);
    }
}

describe('Speechify voice files match their manifest', () => {
    const local = files.filter(({ file }) => !file.parts.some((part) => /^https?:\/\//i.test(part)));
    it.each(local.map(({ voice, file }) => [`${voice.id}/${file.name}`, voice, file]))('%s', (label, voice, file) => {
        const paths = partPaths(voice, file);
        for (const p of paths) expect(fs.existsSync(p), `${p} is missing`).toBe(true);
        if (paths.some(isLfsPointer)) return;
        const hash = crypto.createHash('sha256');
        let bytes = 0;
        for (const p of paths) {
            const data = fs.readFileSync(p);
            bytes += data.length;
            hash.update(data);
        }
        expect(bytes, `${label} size`).toBe(file.bytes);
        expect(hash.digest('hex').slice(0, file.sha.length), `${label} is not the file the manifest lists; copy it again from spfy/wasm/dist`).toBe(file.sha);
    });
});
