import { WorkflowEditor } from '@/features/editor/workflow-editor';

interface WorkflowEditorPageProps {
  params: { id: string };
}

export default function WorkflowEditorPage({ params }: WorkflowEditorPageProps) {
  return (
    <div className="h-screen overflow-hidden">
      <WorkflowEditor workflowId={params.id} />
    </div>
  );
}
