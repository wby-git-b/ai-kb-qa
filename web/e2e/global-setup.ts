import { prepareTestEnvironment } from '../test/helpers/test-db';

/** E2E 全局准备：建测试库 + 迁移 + 清空数据（与集成测试同一套） */
export default async function globalSetup(): Promise<void> {
  await prepareTestEnvironment();
}
