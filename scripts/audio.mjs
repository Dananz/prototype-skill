import { basename, extname, join, resolve } from 'node:path'
import { closeSync, copyFileSync, constants, openSync, readSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { letterOf, numberOf } from '../app/numbers.mjs'
import { createPlayer } from '../app/shell/audio/engine.mjs'

const formats = {
  wav: b => ['RIFF', 'RF64'].includes(b.slice(0, 4)) && b.slice(8, 12) === 'WAVE',
  mp3: b => b.startsWith('ID3') || (b.charCodeAt(0) === 255 && (b.charCodeAt(1) & 224) === 224),
  ogg: b => b.startsWith('OggS'), opus: b => b.startsWith('OggS'),
  flac: b => b.startsWith('fLaC'), m4a: b => b.slice(4, 8) === 'ftyp',
  webm: b => b.startsWith('\x1a\x45\xdf\xa3'),
}

// Validate every input before creating a variant or writing an output file.
export function inputs(paths, names, previous = {}) {
  if (!paths.length) throw Error('usage: proto audio <slug> <file> … [--names \'["First","Second"]\'] [--inline output.html]')
  const labels = names === undefined ? paths.map(p => basename(p, extname(p))) : JSON.parse(names)
  if (!Array.isArray(labels) || labels.length !== paths.length || !labels.every(n => typeof n === 'string' && n.trim())) throw Error('--names needs a JSON array with one name per file')
  const last = Math.max(0, ...Object.keys(previous).map(numberOf))
  return paths.map((path, i) => {
    const file = basename(path), ext = extname(file).slice(1).toLowerCase(), id = letterOf(last + i + 1)
    if (!id) throw Error('Too many variants')
    if (!Object.hasOwn(formats, ext) || !statSync(path).isFile()) throw Error('Expected an audio file: ' + path)
    const header = Buffer.alloc(12), fd = openSync(path, 'r')
    try {
      if (readSync(fd, header) !== header.length || !formats[ext](header.toString('latin1'))) throw Error('Invalid audio header: ' + file)
    } finally { closeSync(fd) }
    return { id, name: labels[i].trim(), file, path, asset: id + '.' + ext }
  })
}

// A normal variant module preserves the regular route, history, pick and export mechanisms.
// Import only this option's asset so a single-file export doesn't include its siblings.
export function writeSounds(folder, ext, clips) {
  const assets = join(folder, 'audio')
  for (const { id, asset } of clips) {
    if (existsSync(join(assets, asset)) || existsSync(join(folder, id + '.' + ext))) throw Error('Audio variant already exists: ' + id)
  }
  mkdirSync(assets, { recursive: true })
  for (const { id, name, file, asset, path } of clips) {
    copyFileSync(path, join(assets, asset), constants.COPYFILE_EXCL)
    const props = JSON.stringify({ name, file }).replaceAll('<', '\\u003c')
    const src = "import src from './audio/" + asset + "?url'\n"
    const page = ext === 'vue'
      ? '<script setup>\n' + src + "import { onMounted, onUnmounted, ref } from 'vue'\nimport { mountSound } from '../../../shell/audio/view'\n" +
        'const host = ref(null)\nlet unmount\nonMounted(() => { unmount = mountSound(host.value, { src, ...' + props + ' }) })\nonUnmounted(() => unmount?.())\n</script>\n<template><div ref="host" class="h-full" /></template>\n'
      : src + "import { SoundPage } from '../../../shell/audio/view'\n\nexport default function Sound() {\n  return <SoundPage clip={{ src, ..." + props + " }} />\n}\n"
    writeFileSync(join(folder, id + '.' + ext), page, { flag: 'wx' })
  }
}

export function inlineAudio(clips, flags) {
  const out = resolve(String(flags.inline))
  if (!/\.html$/i.test(out)) throw Error('--inline needs an output .html path')
  if (flags.link && !/^https?:\/\//i.test(flags.link)) throw Error('--link needs the live HTTP or HTTPS gallery URL')
  const he = flags.lang === 'he'
  const data = { he, title: flags.ask || flags.title || (he ? 'איזה צליל עדיף?' : 'Which sound do you prefer?'),
    link: flags.link || '', clips: clips.map(({ file, name, path }) => ({ file, name, bytes: gzipSync(readFileSync(path)).toString('base64') })) }
  const template = readFileSync(new URL('./audio/inline.html', import.meta.url), 'utf8')
  const html = template.replace('/*player*/', () => createPlayer.toString())
    .replace('/*data*/', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  writeFileSync(out, html, { flag: 'wx' })
  return out
}
