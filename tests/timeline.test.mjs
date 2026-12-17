import test from 'node:test'
import assert from 'node:assert/strict'

import {
  deriveTrajectoryTimeline,
  resolveDeferredTimelinePan,
} from '../src/vendor/trajectory/timeline.ts'

const STEP_FRACTION = 2 / 3

function cells(prefix, count, startedAt, step = 1_000) {
  return Array.from({ length: count }, (_, offset) => ({
    index: offset + 1,
    recordId: `${prefix}-${offset}`,
    kind: 'message',
    text: `${prefix}-${offset}`,
    timeSeconds: 1,
    startedAt: startedAt + offset * step,
  }))
}

function turn(cellsOfTurn) {
  return { turn: null, groups: [{ title: 'Step', step: 1, cells: cellsOfTurn }] }
}

function pending(model, size = model.end - model.start) {
  const anchor = model.spans.reduce((left, right) => right.start < left.start ? right : left)
  return {
    fromStart: model.start,
    size,
    anchorStart: anchor.start,
    ...(anchor.key === undefined ? {} : { anchorKey: anchor.key }),
  }
}

test('sequence: loading an earlier page shifts the window without rescaling it', () => {
  const oldModel = deriveTrajectoryTimeline([turn(cells('old', 4, 0))], 'sequence')
  assert.equal(oldModel.start, 0)
  assert.equal(oldModel.end, 4)

  const older = cells('older', 4, 0)
  const shiftedOld = cells('old', 4, 0).map(cell => ({ ...cell, index: cell.index + 4 }))
  const nextModel = deriveTrajectoryTimeline(
    [turn(older), turn(shiftedOld)],
    'sequence',
  )
  assert.equal(nextModel.start, 0)
  assert.equal(nextModel.end, 8)
  assert.equal(nextModel.spans.find(span => span.key === 'record:old-0').start, 4)

  const next = resolveDeferredTimelinePan(nextModel, pending(oldModel), STEP_FRACTION)
  assert.ok(next, 'the deferred pan must resolve even though sequence start stays 0')
  assert.equal(next.end - next.start, 4)
  assert.ok(Math.abs(next.start - (4 - 4 * STEP_FRACTION)) < 1e-9)
})

test('sequence: streaming records appended to the tail do not complete a pending pan', () => {
  const oldModel = deriveTrajectoryTimeline([turn(cells('old', 4, 0))], 'sequence')
  const appended = cells('old', 4, 0)
  appended.push(...cells('new', 2, 4_000).map(cell => ({ ...cell, index: cell.index + 4 })))
  const nextModel = deriveTrajectoryTimeline([turn(appended)], 'sequence')

  const next = resolveDeferredTimelinePan(nextModel, pending(oldModel), STEP_FRACTION)
  assert.equal(next, null)
})

test('duration: prepending an idle gap remaps the compressed coordinate of the window', () => {
  const oldModel = deriveTrajectoryTimeline([turn(cells('old', 3, 10_000))], 'duration')
  assert.equal(oldModel.start, 10_000)
  assert.equal(oldModel.end, 13_000)

  const nextModel = deriveTrajectoryTimeline(
    [turn(cells('older', 3, 1_000)), turn(cells('old', 3, 10_000))],
    'duration',
  )
  assert.equal(nextModel.start, 1_000)
  const anchor = nextModel.spans.find(span => span.key === 'record:old-0')
  assert.equal(anchor.start, 4_000)

  const next = resolveDeferredTimelinePan(nextModel, pending(oldModel), STEP_FRACTION)
  assert.ok(next)
  assert.equal(next.end - next.start, 3_000)
  assert.equal(next.start, 2_000)
  assert.equal(next.end, 5_000)
})

test('time: an earlier page that leaves the old timestamp in place still pans', () => {
  const oldModel = deriveTrajectoryTimeline([turn(cells('old', 3, 10_000))], 'actual')
  assert.equal(oldModel.start, 10_000)
  const nextModel = deriveTrajectoryTimeline(
    [turn(cells('older', 3, 7_000)), turn(cells('old', 3, 10_000))],
    'actual',
  )
  assert.equal(nextModel.start, 7_000)
  const next = resolveDeferredTimelinePan(nextModel, pending(oldModel), STEP_FRACTION)
  assert.ok(next)
  assert.equal(next.end - next.start, 3_000)
  assert.equal(next.start, 10_000 - 3_000 * STEP_FRACTION)
})
