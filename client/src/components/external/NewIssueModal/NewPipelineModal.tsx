/*
 * Body for `mode === "new-pipeline"`. Renders the pipeline form:
 *   - Project picker
 *   - Title (no auto-detect hint — pipeline has no phase)
 *   - AutonomyToggle (always — action-driven, not phase-driven)
 *   - Description textarea
 *   - Leadwright fields (opt-in)
 *   - Advanced parameters (no Required section unless schema declares one;
 *     RequiredParamsFragment is also wired in case a custom pipeline action
 *     declares required params)
 *   - Live CommandPreviewPanel (no phase)
 */

import { CommandPreviewPanel } from "../CommandPreviewPanel";
import { FieldLabel } from "./FieldLabel";
import { LeadwrightFieldsFragment } from "./LeadwrightFields";
import { MoreOptionsDisclosure } from "./MoreOptionsDisclosure";
import { paramsToPreview } from "./paramHelpers";
import {
  AdvancedParamsFragment,
  RequiredParamsFragment,
} from "./ParamSections";
import {
  AutonomyFieldFragment,
  DescriptionFieldFragment,
  ProjectFieldFragment,
  RuntimeFieldFragment,
  TitleFieldFragment,
} from "./SimpleFields";
import type { UseNewIssueFormReturn } from "./useNewIssueForm";

export function NewPipelineModal({ form }: { form: UseNewIssueFormReturn }) {
  return (
    <>
      <ProjectFieldFragment
        scopedProject={form.scopedProject}
        selectedProjectId={form.selectedProjectId}
        setSelectedProjectId={form.setSelectedProjectId}
        realProjects={form.realProjects}
      />
      <TitleFieldFragment title={form.title} setTitle={form.setTitle} />
      <RuntimeFieldFragment runtime={form.runtime} setRuntime={form.setRuntime} availability={form.runtimeAvailability} codexIntegrationMode={form.codexIntegrationMode} />

      {form.showAutonomyToggle && (
        <AutonomyFieldFragment
          autonomy={form.autonomy}
          setAutonomy={form.setAutonomy}
          runtime={form.runtime}
        />
      )}

      <DescriptionFieldFragment
        description={form.description}
        setDescription={form.setDescription}
        runtime={form.runtime}
      />

      {/* Required params stay visible — a hidden required field would
          disable Launch with no visible cause. */}
      <RequiredParamsFragment
        requiredFields={form.requiredFields}
        advancedFields={form.advancedFields}
        paramValues={form.paramValues}
        setParamValues={form.setParamValues}
        revealedSecrets={form.revealedSecrets}
        setRevealedSecrets={form.setRevealedSecrets}
        paramEnabled={form.paramEnabled}
        onParamEnableToggle={form.onParamEnableToggle}
        advancedOpen={form.advancedOpen}
        setAdvancedOpen={form.setAdvancedOpen}
      />

      <MoreOptionsDisclosure
        open={form.moreOptionsOpen}
        onToggle={() => form.setMoreOptionsOpen((v) => !v)}
      >
        <LeadwrightFieldsFragment
          assignmentHint={form.runtime==="claude"}
          showLeadDomain={form.showLeadDomain}
          showLeadPriority={form.showLeadPriority}
          showLeadComplexityHint={form.showLeadComplexityHint}
          showLeadTags={form.showLeadTags}
          showLeadBlockedBy={form.showLeadBlockedBy}
          leadDomain={form.leadDomain}
          setLeadDomain={form.setLeadDomain}
          leadPriority={form.leadPriority}
          setLeadPriority={form.setLeadPriority}
          leadComplexityHint={form.leadComplexityHint}
          setLeadComplexityHint={form.setLeadComplexityHint}
          leadTagsRaw={form.leadTagsRaw}
          setLeadTagsRaw={form.setLeadTagsRaw}
          leadBlockedByRaw={form.leadBlockedByRaw}
          setLeadBlockedByRaw={form.setLeadBlockedByRaw}
        />
        <AdvancedParamsFragment
          requiredFields={form.requiredFields}
          advancedFields={form.advancedFields}
          paramValues={form.paramValues}
          setParamValues={form.setParamValues}
          revealedSecrets={form.revealedSecrets}
          setRevealedSecrets={form.setRevealedSecrets}
          paramEnabled={form.paramEnabled}
          onParamEnableToggle={form.onParamEnableToggle}
          advancedOpen={form.advancedOpen}
          setAdvancedOpen={form.setAdvancedOpen}
        />

        <FieldLabel
          label="Command preview"
          hint="generated from .shipwright-webui/actions.json · auto-updates"
        >
          <CommandPreviewPanel
            mode="new-pipeline"
            title={form.title}
            description={form.description}
            projectPath={form.selectedProject?.path ?? ""}
            sessionUuid="<session-uuid>"
            autonomy={form.showAutonomyToggle ? form.autonomy : undefined}
            parameters={paramsToPreview(
              form.currentSchema,
              form.paramValues,
              form.paramEnabled,
            )}
          />
        </FieldLabel>
      </MoreOptionsDisclosure>
    </>
  );
}
