# 语音模型、外部数据和使用边界

## 本机中文转写

唯一推理模型是 k2-fsa 发布的 `sherpa-onnx-paraformer-zh-small-2024-03-09`。它在店主电脑上用 CPU 两线程执行，无需 GPU、账号或 API 密钥。浏览器采集的音频经本机回环接口交给 [speech.py](speech.py)。程序读取 PCM WAV，转单声道，按需重采样为 16 kHz，再用离线 Paraformer 转写。内存按需加载模型，不将原始音频、转写原文写入 SQLite。

- **安装**　使用 Windows x64 和 CPython 3.12 x64，在本题根目录运行 `安装依赖与模型.cmd`。在线安装会访问模型发行站点与 Python 软件包源。离线安装和故障排查参见[安装与来源](依赖与来源.md)。[安装器](install_model.py)核对下列 SHA-256，校验二进制依赖并实际加载模型。已安装的同版本可复用。
- **位置**　`model/model.int8.onnx`、`model/tokens.txt`、`model/README.md`。依赖通过 [requirements.txt](requirements.txt) 锁定，安装在 `vendor/` 或沿用解释器已有的匹配版本。源码分发不含权重或第三方二进制。
- **降级**　模型或组件未就绪时可登录、键入文字解析、手填、改账、查看报表、备料及交接。读取 WAV 与麦克风识别都需要模型。安装后重启服务，再试录音。解析、金额校验、日报周报与备料计算均使用本题规则，无额外权重。未接入云语音、DeepSeek 或其他大语言模型。

## 外部数据流

只有天气查询需要外部业务 API。店主确认区域后，可按保存的城市中心请求 [Open-Meteo Forecast API v1](https://open-meteo.com/en/docs)。后端使用 `/v1/forecast` 默认预报组合，读取北京时间次日的最高降水概率、最高气温和天气代码。只有降水概率影响备料。服务端按城市和目标日缓存 600 秒，预报会随发布时间变化。项目未下载或部署气象模型。

应用请求包含公开城市中心、时区、日期范围与天气字段，不带账号、音频、设备坐标或流水。定位只在点击后由浏览器请求，设备的位置服务由系统和浏览器管理。可跳过定位并用地图或列表选城。启动前设置 `SAIG_OFFLINE=1` 可以完全禁用应用天气请求。缺少预报时手填概率，若缺少同星期历史则另填预计碗数。

## 运行库与服务

| 项目 | 版本、用途和来源 |
|---|---|
| 业务网页与后端 | 项目自写 HTML、CSS、JavaScript 和 Python 规则。使用工程内的 `base.py`、`core.js` 和 SQLite。未引入第三方记账模板。 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 与 [核心库](https://pypi.org/project/sherpa-onnx-core/2.0.4/) | [2.0.4](https://pypi.org/project/sherpa-onnx/2.0.4/)，Apache-2.0。使用离线 Paraformer 接口，未修改库源码。 |
| [NumPy](https://pypi.org/project/numpy/2.3.5/) | 2.3.5，BSD-3-Clause，二进制包所含第三方组件按其附带许可。用于 PCM 数值处理和重采样。 |
| [Playwright](https://www.npmjs.com/package/playwright/v/1.62.1) | 1.62.1，Apache-2.0，仅复测。 |
| 合成样本 | `cases.json` 中自编虚构业务句，由 `voice_cases.ps1` 调用本机 Windows System.Speech 和 Microsoft Huihui Desktop 生成。未附带声音引擎。重生成会改写 `tests/audio`，请在副本中执行。 |
| [Open-Meteo](https://open-meteo.com/en/docs) | 所选城市次日降水概率、最高温及天气代码。注明来源并遵守 [免费接口使用条款](https://open-meteo.com/en/terms) 和 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。默认采用非商业接口，商业部署另核授权。 |

### 模型与校验值

[下载原始压缩包](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-paraformer-zh-small-2024-03-09.tar.bz2)，名称为 `sherpa-onnx-paraformer-zh-small-2024-03-09.tar.bz2`，大小 77,992,048 字节。下表为本次归档文件的实测 SHA-256，用于复现同一版本。安装器仅读取指定文件，不运行压缩包内脚本。

| 文件 | SHA-256 |
|---|---|
| 压缩包 | `da92b3db5218c5be53aad53e57d1b6e63e7fc98a0e054fbdd6dbe18e9c6b1450` |
| model.int8.onnx | `3ef6c19369b912f7caf3cef8e545c5ccd1a33d9d7ec792a46668dc41c4b229ec` |
| tokens.txt | `4b2d964e18b9cf139b473003b6698fb2ed9a2a5ec55b93daa677b28f578897aa` |
| README.md | `d6ae99ac487417428a0685f518a52395580d3d204da76b566a5eb20744d14a8d` |

本次核验中，压缩包说明指向 [crazyant 的量化 ONNX 版](https://www.modelscope.cn/models/crazyant/speech_paraformer_asr_nat-zh-cn-16k-common-vocab8358-onnx/summary)，其模型卡指向 [原始 TensorFlow 版](https://modelscope.cn/models/damo/speech_paraformer_asr_nat-zh-cn-16k-common-vocab8358-tensorflow1/summary)。原始模型的 ModelScope 元数据标示 Apache License 2.0，转换版的许可字段为空。sherpa-onnx 的运行库许可不能用来推断权重许可。对外再分发模型或商用前需向权利方确认。

## 本地地理资源

本地地图使用阿里云 DataV [行政区域中心清单](https://geo.datav.aliyun.com/areas_v3/bound/all.json) 与 [省级轮廓](https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json)。2026 年 12 月 19 日取得。outline.json 保留省级地理要素，cities.json 选取城市等 370 个区域中心并将经纬度保留三位小数。只用于选择预报区域，不用于门牌定位、测绘、导航或法定行政区划判断。使用和分发应遵守来源方要求，公开发布前应另行核对地图授权与审图要求。定位结果可能受设备、坐标系统与城市边界影响，需由用户确认。地图绘制使用本机 Canvas，无在线瓦片请求。
