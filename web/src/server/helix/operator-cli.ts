import {
  HelixColdRecoveryOperator,
  HelixReconciler,
  type HelixColdRecoveryOptions,
  type HelixReconcileOptions,
} from "./operator";
import { initializeHelixRuntimeComponents } from "./runtime";

export async function runReconcileCli(options: HelixReconcileOptions) {
  const components = await initializeHelixRuntimeComponents(process.env);
  return new HelixReconciler(components).run(options);
}

export async function runColdRecoveryCli(options: HelixColdRecoveryOptions) {
  const components = await initializeHelixRuntimeComponents(process.env);
  return new HelixColdRecoveryOperator(components).run(options);
}
