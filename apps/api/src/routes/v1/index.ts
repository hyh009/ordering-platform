import { Router } from 'express';

import adminAiOrderingRouter from './admin/aiOrdering';
import adminAiOrderingEvalGoalsRouter from './admin/aiOrderingEvalGoals';
import adminAiOrderingEvalGroupsRouter from './admin/aiOrderingEvalGroups';
import adminAiOrderingEvalModelsRouter from './admin/aiOrderingEvalModels';
import adminAiOrderingEvalRulesRouter from './admin/aiOrderingEvalRules';
import adminAiOrderingEvalRunsRouter from './admin/aiOrderingEvalRuns';
import allergensRouter from './admin/allergens';
import dietaryMarkersRouter from './admin/dietaryMarkers';
import organizationsRouter from './admin/organizations/_router';
import usersRouter from './admin/users';
import authRouter from './auth';
import healthRouter from './health';
import merchantMetadataRouter from './merchant/metadata/_router';
import merchantStoresRouter from './merchant/stores/_router';
import publicRouter from './public/_router';

const router = Router();

router.use('/auth', authRouter);
router.use('/admin/ai-ordering/eval-goals', adminAiOrderingEvalGoalsRouter);
router.use('/admin/ai-ordering/eval-groups', adminAiOrderingEvalGroupsRouter);
router.use('/admin/ai-ordering/eval-models', adminAiOrderingEvalModelsRouter);
router.use('/admin/ai-ordering/eval-rules', adminAiOrderingEvalRulesRouter);
router.use('/admin/ai-ordering/eval-runs', adminAiOrderingEvalRunsRouter);
router.use('/admin/ai-ordering', adminAiOrderingRouter);
router.use('/admin/allergens', allergensRouter);
router.use('/admin/dietary-markers', dietaryMarkersRouter);
router.use('/admin/organizations', organizationsRouter);
router.use('/admin/users', usersRouter);
router.use('/health', healthRouter);
router.use('/merchant/metadata', merchantMetadataRouter);
router.use('/merchant/stores', merchantStoresRouter);
router.use('/public', publicRouter);

export default router;
