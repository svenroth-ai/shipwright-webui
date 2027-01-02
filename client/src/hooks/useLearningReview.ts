import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../lib/externalApi";
import { fetchLearningReview, saveLearningReview, type SavedLearningReview } from "../lib/learningReviewApi";
import { clearLocalReview,readLocalReview,type ReviewSession } from "../lib/learningReviewSession";

export const learningReviewKey=(id:string)=>["assistant-learning-review",id] as const;
export function useLearningReview(id:string,enabled=true) {
  const cache=useQueryClient();
  const key=learningReviewKey(id);
  const query=useQuery({queryKey:key,queryFn:()=>fetchLearningReview(id),enabled,retry:false,refetchOnWindowFocus:true});
  const mutation=useMutation({mutationFn:({revision,session,importLegacy}:{revision:number;session:ReviewSession|null;importLegacy?:boolean})=>
    saveLearningReview(id,revision,session,importLegacy),retry:false,onSuccess:(saved,request)=>{
      cache.setQueryData<SavedLearningReview>(key,current=>current&&current.revision>saved.revision?current:saved);
      if(request.importLegacy||request.session===null)clearLocalReview(id);
    }});
  const local=readLocalReview(id);
  const unsupported=query.error instanceof ApiError&&query.error.code==="learning_review_unsupported";
  const canImport=!!local&&query.data?.revision===0&&query.data.session===null;
  const session=query.data?.session??((unsupported||canImport)?local:null)??null;
  async function readLatest():Promise<SavedLearningReview> {
    const result=await query.refetch();
    if(result.isError||!result.data)throw result.error??Error("Review unavailable");
    return result.data;
  }
  async function save(revision:number,session:ReviewSession|null,importLegacy=false) {
    return mutation.mutateAsync({revision,session,importLegacy});
  }
  async function migrate() {
    if(!canImport||!local)return;
    try{await save(0,local,true);}catch{/* Keep the original local review; show the failure through mutation state. */}
  }
  return {data:query.data,session,legacy:local,canImport,unsupported,loading:enabled&&query.isPending,error:enabled&&query.isError&&!unsupported,
    saving:mutation.isPending,saveError:mutation.isError,save,readLatest,migrate,retry:()=>{mutation.reset();void query.refetch();}};
}
export type LearningReviewController=ReturnType<typeof useLearningReview>;
