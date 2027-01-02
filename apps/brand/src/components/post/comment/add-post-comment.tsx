"use client";

import { useAdminBrand } from "~/utils/admin-brand";
import { useState } from "react";
import { motion } from "framer-motion";
import { Send } from "lucide-react";
import { type SubmitHandler, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api } from "~/utils/api";

import { useSession } from "next-auth/react";
import { Button } from "@wadzzo/ui/poster/button";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import { cn } from "@wadzzo/ui/lib/cn";
import CustomAvatar from "~/components/common/custom-avatar";

export const CommentSchema = z.object({
  content: z.string().min(1, "Comment cannot be empty").max(1000, "Comment is too long"),
  postId: z.number(),
  parentId: z.number().optional(),
});

export function AddPostComment({ postId }: { postId: number }) {
  const { data: session } = useSession();
  const acting = useAdminBrand();
  const [isFocused, setIsFocused] = useState(false);

  const commentMutation = api.fan.post.createComment.useMutation({
    onSuccess: () => {
      reset();
      setIsFocused(false);
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<z.infer<typeof CommentSchema>>({
    resolver: zodResolver(CommentSchema),
    defaultValues: { postId, content: "" },
  });

  const contentValue = watch("content");

  const onSubmit: SubmitHandler<z.infer<typeof CommentSchema>> = (data) => {
    commentMutation.mutate(data);
  };

  return (
    <motion.div
      className="flex w-full gap-2"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <div className="shrink-0">
        <CustomAvatar url={(acting ? acting.image : session?.user.image) ?? ""} />
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="flex-1">
        <div className="space-y-2">
          <div className="relative">
            <Textarea
              {...register("content")}
              placeholder="Write a comment..."
              className={cn(
                "min-h-[40px] resize-none pr-10 transition-all duration-200",
                isFocused ? "min-h-[80px]" : "min-h-[40px]",
              )}
              onFocus={() => setIsFocused(true)}
              onBlur={() => !contentValue && setIsFocused(false)}
            />

            <Button
              type="submit"
              size="sm"
              className="shadow-foreground absolute right-2 bottom-2 h-8 w-8 p-0 shadow-xs"
              disabled={commentMutation.isPending || !contentValue?.trim()}
            >
              {commentMutation.isPending ? (
                <div className="border-primary h-4 w-4 animate-spin rounded-full border-2 border-t-transparent" />
              ) : (
                <Send size={16} />
              )}
              <span className="sr-only">Send comment</span>
            </Button>
          </div>

          {errors.content && <p className="text-destructive text-xs">{errors.content.message}</p>}
        </div>
      </form>
    </motion.div>
  );
}
