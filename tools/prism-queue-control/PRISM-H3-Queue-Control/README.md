# PRISM H3 Queue Control

为 PRISM H3 控制台提供等待队列原地排序接口：`POST /prism/queue/reorder`。

接口只重新分配现有等待任务的优先级，不删除、不重提任务，也不触碰正在运行的任务。请求必须携带当前全部等待任务 ID；若队列在操作期间发生变化，接口返回 `409`。
