// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Shared by the two offline CPU previews.
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

export function writePng(file,rgba,W,H) {
  function chunk(name,data) {
    const buf = Buffer.alloc(12+data.length)
    buf.writeUInt32BE(data.length)
    buf.write(name,4)
    data.copy(buf,8)
    buf.writeUInt32BE(crc32(buf.subarray(4,-4)),buf.length-4)
    return buf
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(W)
  header.writeUInt32BE(H,4)
  header[8] = 8
  header[9] = 6
  const rows = Buffer.alloc(H*(1+4*W))
  for (let j=0; j<H; j++) rows.set(rgba.subarray(j*4*W,(j+1)*4*W),j*(1+4*W)+1)
  writeFileSync(file,Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))
  ]))
}
