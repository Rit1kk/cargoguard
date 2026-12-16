import { Euler, MathUtils, Quaternion } from 'three'

export function createCaseMotion(pose, lid) {
  let source
  let targetLid = 0
  const targetPose = new Quaternion()
  const angles = new Euler(0, 0, 0, 'ZXY')

  function setPacket(reading, readingSource) {
    const pitch = reading?.pitch ?? null
    const roll = reading?.roll ?? null
    const lidOpen = reading?.lid ?? null
    const knownPose = pitch !== null && roll !== null
    targetLid = lidOpen === true ? -MathUtils.degToRad(103) : 0
    angles.set(knownPose ? MathUtils.degToRad(pitch % 360) : 0, 0,
      knownPose ? MathUtils.degToRad(roll % 360) : 0)
    targetPose.setFromEuler(angles)
    if (!knownPose || source !== readingSource) pose.quaternion.copy(targetPose)
    if (lidOpen === null || source !== readingSource) lid.rotation.x = targetLid
    source = readingSource
  }

  function advance(amount) {
    lid.rotation.x = MathUtils.lerp(lid.rotation.x, targetLid, amount)
    pose.quaternion.slerp(targetPose, amount)
    const lidMoving = Math.abs(lid.rotation.x - targetLid) > 0.001
    const poseMoving = pose.quaternion.angleTo(targetPose) > 0.001
    if (!lidMoving) lid.rotation.x = targetLid
    if (!poseMoving) pose.quaternion.copy(targetPose)
    return lidMoving || poseMoving
  }

  return { setPacket, advance }
}
