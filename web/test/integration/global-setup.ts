import { prepareTestEnvironment } from '../helpers/test-db';

/** vitest 集成测试全局准备：建测试库 + 迁移 + 清空数据 */
export default async function globalSetup(): Promise<void> {
  await prepareTestEnvironment();
}
