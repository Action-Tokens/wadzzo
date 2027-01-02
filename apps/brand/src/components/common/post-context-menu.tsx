import { useActorId } from "~/utils/admin-brand";
import { api } from "~/utils/api";
import ContextMenu from "./context-menu";

export function PostContextMenu({
  creatorId,
  postId,
  setDeletePostId,
}: {
  creatorId: string;
  postId: number;
  setDeletePostId: (postId: number) => void;
}) {
  const me = useActorId();
  const deletePost = api.fan.post.deletePost.useMutation();

  const handleDelete = () => {
    setDeletePostId(postId);
    deletePost.mutate(postId);
  };

  if (me === creatorId) {
    return <ContextMenu handleDelete={handleDelete} isLoading={deletePost.isPending} />;
  }
}
