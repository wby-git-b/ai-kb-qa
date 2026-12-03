import { applyTestEnv } from '../helpers/test-env';

// 必须先于任何 app 模块 import：prisma / getEnv 在模块加载时读取环境
applyTestEnv();
