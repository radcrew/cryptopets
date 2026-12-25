/**
 * Public surface of the progression feature: trained genes, Bond and tier for the 3.0
 * contracts. External code imports from `@features/progression`.
 */
export { allocateGenePoints, type AllocateFailure } from './allocate';
export {
    effectiveBond,
    growthOf,
    planAllocation,
    trainedColumns,
    trainedOf,
    type AllocationRefusal,
    type GrowthView,
    type TrainedColumns,
} from './genes';
export { findGrowth } from './growth';
export { postAllocate } from './progression.controller';
