// 首页、工作台和直达链接共用这份启用列表。其他实验保留源码，暂不导入。
import { FourFExperiment } from './four-f/index.js';
import { MichelsonExperiment } from './michelson/index.js';
import { QwlsiExperiment } from './qwlsi/index.js';

export const EXPERIMENTS = [FourFExperiment, MichelsonExperiment, QwlsiExperiment];

export function getExperimentById(id) {
    return EXPERIMENTS.find(exp => exp.id === id);
}
