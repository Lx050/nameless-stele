# 配乐来源与许可

全部配乐为古琴实录，演奏者 **Charlie Huang**，原始录音发布于 Wikimedia Commons。
游戏中使用的是节选：截取片段、加淡入淡出、响度统一，并重新编码为 MP3（由 `tools/make_music.sh` 生成）。

> 当前状态：`title.mp3`、`choice.mp3` 已就位；其余八段的原始录音因 Wikimedia 对构建环境限流暂未取到，
> 游戏里缺失的段落会自动退到已有的曲子（人物段 → 泛音段，告别 → 标题曲），不会报错或突然无声。
> 补齐方法：从下表链接下载原始 `.ogg`，放进同一目录后运行 `tools/make_music.sh <目录>`。

| 游戏中的位置 | 文件 | 曲目 | 许可 | 来源 |
|---|---|---|---|---|
| 标题页 | `title.mp3` | 《秋風詞》Qiu Feng Ci（琴歌） | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Qiu_Feng_Ci.ogg |
| 周伯 | `zhoubo.mp3` | 《流水》Liu Shui | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Liu_Shui.ogg |
| 赵成 | `zhaocheng.mp3` | 《平沙落鴈》Pingsha Luoyan | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Pingsha_Luoyan.ogg |
| 柳娘 | `liuniang.mp3` | 《佩蘭》Pei Lan | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Pei_Lan.ogg |
| 陆生 | `lusheng.mp3` | 《醉漁唱晚》Zuiyu Changwan | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Guqin-Zuiyu_Changwan.ogg |
| 阿木 | `amu.mp3` | 《酒狂》Jiu Kuang | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Jiu_Kuang.ogg |
| 许文 | `xuwen.mp3` | 《孔子讀易》Kongzi Duyi | CC BY 2.5 | https://commons.wikimedia.org/wiki/File:Kongzi_Duyi.ogg |
| 第二、三幕（取舍） | `choice.mp3` | 泛音 / 正調音階 | 公有领域 | https://commons.wikimedia.org/wiki/File:Fanyin.ogg ，https://commons.wikimedia.org/wiki/File:Zheng_diao.ogg |
| 第四幕（告别） | `farewell.mp3` | 《陽關三疊》Yangguan Sandie | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Guqin-Yangguan_Sandie.ogg |
| 尾声（六百年后） | `later.mp3` | 《梅花三弄》泛音段 | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:MHSN_clip.ogg |

许可证全文：
- CC BY 2.5：https://creativecommons.org/licenses/by/2.5/
- CC BY-SA 3.0：https://creativecommons.org/licenses/by-sa/3.0/

按 CC BY-SA 3.0 的要求，`lusheng.mp3`、`farewell.mp3`、`later.mp3` 这三个节选文件同样以 CC BY-SA 3.0 提供；游戏的其余部分不受此影响。
