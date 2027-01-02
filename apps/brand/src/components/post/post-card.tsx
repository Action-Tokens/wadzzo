"use client";

import { useHref } from "~/utils/admin-brand";
import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@wadzzo/ui/poster/button";
import { Card, CardContent, CardFooter, CardHeader } from "@wadzzo/ui/poster/card";
import { Badge } from "@wadzzo/ui/components/badge";
import {
  Heart,
  MessageCircle,
  Share2,
  Lock,
  Globe,
  Bookmark,
  Flag,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Loader2,
  LockOpen,
} from "lucide-react";
import { cn } from "@wadzzo/ui/lib/cn";
import MediaGallery from "./media-gallery";
import type { Media, Post } from "@wadzzo/db";
import { api } from "~/utils/api";
import CustomAvatar from "../common/custom-avatar";
import { CommentSection } from "./comment/post-comment-section";
import { Preview } from "../common/quill-preview";
import { PostContextMenu } from "../common/post-context-menu";
import Link from "next/link";
import ShareModal from "../modals/share-post-modal";

interface PostCardProps {
  post: Post & {
    medias: Media[];
    subscription?: {
      id: number;
      name: string;
      price: number;
    } | null;
    creator: {
      id: string;
      name: string;
      profileUrl: string | null;
      pageAsset?: {
        code: string;
        issuer: string;
      } | null;
      customPageAssetCodeIssuer?: string | null;
    };
  };
  creator: {
    id: string;
    name: string;
    profileUrl: string | null;
    pageAsset?: {
      code: string;
      issuer: string;
    } | null;
    customPageAssetCodeIssuer?: string | null;
  };
  likeCount: number;
  commentCount: number;
  locked: boolean;
  show: boolean;
  media: Media[];
  fullHeight?: boolean; // Optional prop to control height
}

/**
 * The post body: a block (the rich-text preview renders divs, which a <p> can't hold), with
 * the editor's own padding removed so the text lines up with the title above it.
 */
const BODY = "text-foreground cursor-pointer [&_.ql-editor]:p-0!";

export default function PostCard({
  post,
  creator,
  likeCount,
  commentCount,
  locked,
  show,
  media,
  fullHeight,
}: PostCardProps) {
  const [saved, setSaved] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showAllMedia, setShowAllMedia] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [deletePostId, setDeletePostId] = useState<number | null>(null);
  const to = useHref();
  const postUrl = to(`/posts/${post.id}`);
  const { data: liked } = api.fan.post.isLiked.useQuery(post.id);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [data, setData] = useState<string>("");
  const comments = api.fan.post.getComments.useQuery({
    postId: post.id,
    limit: 5,
  });
  const deleteLike = api.fan.post.unLike.useMutation();
  const likeMutation = api.fan.post.likeApost.useMutation();

  const toggleLike = () => {
    if (liked) {
      deleteLike.mutate(post.id);
    } else {
      likeMutation.mutate(post.id);
    }
  };
  const toggleExpand = () => {
    setExpanded(!expanded);
  };
  const toggleShowAllMedia = () => {
    setShowAllMedia(!showAllMedia);
  };

  const hasLotsOfMedia = media && media.length > 3;

  const displayMedia = showAllMedia ? media : media?.slice(0, 3);

  // Format the timestamp
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      const diffHours = Math.floor(diffTime / (1000 * 60 * 60));
      if (diffHours === 0) {
        const diffMinutes = Math.floor(diffTime / (1000 * 60));
        return `${diffMinutes}m ago`;
      }
      return `${diffHours}h ago`;
    } else if (diffDays < 7) {
      return `${diffDays}d ago`;
    } else {
      return date.toLocaleDateString();
    }
  };

  return (
    <motion.div
      key={post.id}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}

      className=""
    >
      <Card
        className={cn(
          "border-border overflow-hidden shadow-xs transition-shadow hover:shadow-md",
          deletePostId === post.id && "border-destructive/30 animate-pulse",
        )}
      >
        <CardHeader className="p-4 pb-0">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <CustomAvatar url={creator.profileUrl} />

              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{creator.name}</span>

                  <Badge variant={locked ? "outline" : "secondary"} className="text-xs">
                    {locked ? (
                      show ? (
                        <LockOpen className="mr-1 h-3 w-3" />
                      ) : (
                        <Lock className="mr-1 h-3 w-3" />
                      )
                    ) : (
                      <Globe className="mr-1 h-3 w-3" />
                    )}
                    {locked ? (show ? "Unlocked" : "Locked") : "Public"}
                  </Badge>
                </div>
                <p className="text-xs">{formatDate(post.createdAt.toString())}</p>
              </div>
            </div>
            <PostContextMenu
              creatorId={creator.id}
              postId={post.id}
              setDeletePostId={setDeletePostId}
            />
          </div>
        </CardHeader>

        <CardContent className="p-1 md:p-4">
          <div className="space-y-4">
            {!show ? (
              <LockedContent
                price={post.subscription?.price ?? 0}
                assetCode={
                  creator.pageAsset?.code ?? creator.customPageAssetCodeIssuer?.split("-")[0] ?? ""
                }
              />
            ) : (
              <>
                {post.heading && post.heading !== "Heading" && (
                  <Link href={postUrl}>
                    <h2 className="text-xl font-bold">{post.heading}</h2>
                  </Link>
                )}
                <div>
                  {post.content && post.content.length > 400 && !expanded ? (
                    <>
                      <Link href={postUrl}>
                        <div className={BODY}>
                          <Preview value={post.content.substring(0, 400)} />
                        </div>
                      </Link>
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto px-0"
                        onClick={toggleExpand}
                      >
                        See more
                      </Button>
                    </>
                  ) : (
                    <Link href={postUrl}>
                      <div className={BODY}>
                        <Preview value={post.content} />
                      </div>
                    </Link>
                  )}

                  {expanded && post.content && post.content.length > 150 && (
                    <Button variant="link" size="sm" className="h-auto px-0" onClick={toggleExpand}>
                      See less
                    </Button>
                  )}
                </div>

                {media && media.length > 0 && (
                  <div className="min-h-[300px] space-y-2">
                    <MediaGallery media={media} fullHeight={fullHeight} />
                  </div>
                )}
              </>
            )}
          </div>
        </CardContent>

        <CardFooter className="flex flex-col p-4 pt-0">
          <div className="text-muted-foreground mb-2 flex w-full items-center justify-between text-sm">
            <div>{likeCount} likes</div>
            <div>{commentCount} comments</div>
          </div>

          <div className="border-border flex w-full items-center justify-between border-t py-1">
            <Button
              variant="ghost"
              size="sm"
              className={cn("flex-1 gap-2", liked && "text-destructive font-medium")}
              onClick={toggleLike}
              disabled={deleteLike.isPending ?? likeMutation.isPending}
            >
              {(likeMutation.isPending ?? deleteLike.isPending) ? (
                <div className="flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : (
                <Heart className={cn("h-4 w-4", liked && "fill-current")} />
              )}
              Like
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 gap-2"
              onClick={() => setShowComments(!showComments)}
            >
              <MessageCircle className="h-4 w-4" />
              Comment
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 gap-2"
              onClick={() => {
                setShareModalOpen(true);
                setData(postUrl);
              }}
            >
              <Share2 className="h-4 w-4" />
              Share
            </Button>
          </div>
        </CardFooter>
        {showComments && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3 }}
            className="px-4 pb-4"
          >
            <CommentSection postId={post.id} initialCommentCount={commentCount} />
          </motion.div>
        )}
      </Card>
      {shareModalOpen && (
        <ShareModal isOpen={shareModalOpen} setIsOpen={setShareModalOpen} data={data} />
      )}
    </motion.div>
  );
}

// Component to display when content is locked
function LockedContent({ price, assetCode }: { price: number; assetCode: string }) {
  return (
    <div className="border-border bg-muted/50 rounded-lg border p-6">
      <div className="flex flex-col items-center space-y-4 text-center">
        <div className="bg-warning/10 rounded-full p-3">
          <Lock className="text-warning h-6 w-6" />
        </div>
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">Locked Content</h3>
          <p className="text-muted-foreground">
            This content requires {price} {assetCode} to view.
          </p>
        </div>
        <Button className="gap-2">
          <CreditCard className="h-4 w-4" />
          Get Access
        </Button>
      </div>
    </div>
  );
}
