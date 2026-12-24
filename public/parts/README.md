# 自定义零件体素资产目录 (`public/parts/`)

本项目基于 [`danielwh2/ply2d`](https://github.com/danielwh2/ply2d) 实现陀螺 5 层体素拼装与 2.5D 切片渲染。
程序会自动按以下优先级加载每个零件：

1. **MagicaVoxel `.vox` 文件**（如 `./parts/core_wind_eagle.vox`）
2. **水平 PNG 切片条 `.png`**（如 `./parts/core_wind_eagle.png`，从左到右按底→顶切片排列）
3. **内置程序化体素回退**（当上述文件不存在时自动生成，保证项目开箱即玩）

## MagicaVoxel 建模尺寸规范（强烈建议统一）

所有 5 层零件在拼装时会**围绕中心 `(X/2, Y/2)` 对齐**并沿 **Z 轴从底向上堆叠**，请保持统一的水平画布尺寸：

| 层级 | Slot | 建议 X × Y 尺寸 | 建议 Z 高度 | 示例文件名 |
| :--- | :--- | :---: | :---: | :--- |
| 第 5 层（顶） | 战神盖 `core` | `56 × 56` | `6 ~ 7` | `core_wind_eagle.vox` |
| 第 4 层 | 攻击环 `attackRing` | `56 × 56` | `8 ~ 10` | `atk_tempest_scythe.vox` |
| 第 3 层 | 重量/防御环 `weightRing` | `56 × 56` | `6 ~ 7` | `wgt_titan_bastion.vox` |
| 第 2 层 | 中轴 `shaft` | `56 × 56` | `6 ~ 7` | `shf_spring_guard.vox` |
| 第 1 层（底） | 陀尖 `tip` | `56 × 56` | `6 ~ 7` | `tip_flat_rush.vox` |

## 替换美术零代码步骤

1. 在 MagicaVoxel 中按上述尺寸建模，导出 `.vox` 到 `public/parts/` 目录。
2. 确保文件名与 `src/data/parts.ts` 中对应零件的 `asset.voxPath` 一致（或直接修改该路径）。
3. 刷新浏览器，改装台（含 3D 拆解视图）与战斗盘将自动载入你的 `.vox` 模型并预烘焙 60fps 旋转缓存！
