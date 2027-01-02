import { createCallerFactory, createInnerTrpcContext } from "@wadzzo/api";
import { createBrandTrpcContext } from "@wadzzo/api/brand/acting";

export { createCallerFactory };
export const createInnerTRPCContext = createInnerTrpcContext;

/** Context for every tRPC request (pages-router adapter): session, platform, db. */
export const createTRPCContext = createBrandTrpcContext;
