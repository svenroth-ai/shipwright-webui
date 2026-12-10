/*
 * Body for `mode === "new-plain"`. Plain Claude (no skill, no slash command).
 *
 * The runtime is chosen per task, with no phase, autonomy or skill parameters.
 */

import {
  DescriptionFieldFragment,
  ProjectFieldFragment,
  RuntimeFieldFragment,
  TitleFieldFragment,
} from "./SimpleFields";
import type { UseNewIssueFormReturn } from "./useNewIssueForm";

export function NewPlainModal({ form }: { form: UseNewIssueFormReturn }) {
  return (
    <>
      <ProjectFieldFragment
        scopedProject={form.scopedProject}
        selectedProjectId={form.selectedProjectId}
        setSelectedProjectId={form.setSelectedProjectId}
        realProjects={form.realProjects}
      />
      <TitleFieldFragment title={form.title} setTitle={form.setTitle} />
      {form.runtimeSettingsReady && (
        <RuntimeFieldFragment
          runtime={form.runtime}
          setRuntime={form.setRuntime}
          availability={form.runtimeAvailability}
        />
      )}
      <DescriptionFieldFragment
        description={form.description}
        setDescription={form.setDescription}
        runtime={form.runtime}
      />
    </>
  );
}
