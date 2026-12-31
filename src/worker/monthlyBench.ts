// Export the simulation and the controller from one bundle so that the
// closing step sees the very same regionalBooks binding as the controller.
export * from '../sim'
export { Monthly } from './monthly'
export { closeRegions, regionalBooks, transfers } from '../sim/regionalBooks'
export { exportWorld } from '../sim/worldSnapshot'
export { workers as staffAt, state as businessState } from '../sim/workplaceColumns'
