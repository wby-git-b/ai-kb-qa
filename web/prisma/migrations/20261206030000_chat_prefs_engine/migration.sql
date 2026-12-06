-- 问答偏好落库（跨设备生效）+ 消息记录实际回答引擎
ALTER TABLE "User" ADD COLUMN "prefs" JSONB;

ALTER TABLE "Message" ADD COLUMN "engine" TEXT;
