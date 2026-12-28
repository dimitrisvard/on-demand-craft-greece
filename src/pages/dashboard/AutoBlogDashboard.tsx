import React, { useState, useEffect } from "react";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { dataBaseUrl } from "@/integrations/supabase/data-url";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { Plus, Pencil, Trash2, Check, Sparkles, FileText, Settings, Play, Loader2, RotateCcw, X } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import ChatQuestionList from "@/components/leads/ChatQuestionList";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Redesign status pills: tinted background + dot + the existing word.
const PILL = "gap-1.5 rounded-full border-transparent font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']";
const PILL_OK = `${PILL} bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]`;
const PILL_BAD = `${PILL} bg-[#FEF2F2] text-mh-problem hover:bg-[#FEF2F2]`;
const PILL_WARN = `${PILL} bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]`;
const PILL_INFO = `${PILL} bg-mh-tint text-mh-teal hover:bg-mh-tint`;
const PILL_NEUTRAL = `${PILL} bg-mh-desk text-mh-slate hover:bg-mh-desk`;

// Redesign: underline tabs as in the dashboard shell.
const TABS_LIST = "h-auto max-w-full justify-start overflow-x-auto rounded-none border-b border-mh-rule bg-transparent p-0";
const TAB_CLASS = "min-h-[44px] rounded-none border-b-2 border-transparent bg-transparent px-3.5 font-semibold text-mh-muted shadow-none data-[state=active]:border-mh-teal data-[state=active]:bg-transparent data-[state=active]:text-mh-graphite data-[state=active]:shadow-none";

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

interface ArticleTitle {
  id: string;
  title: string;
  processed: boolean;
  processed_at: string | null;
  silo_category: string | null;
  created_at: string;
}

interface GenerationLog {
  id: string;
  summary_data: {
    title?: string;
    translations?: Record<string, { success: boolean; article_id?: string; url?: string }>;
    indexing?: {
      google?: boolean;
      indexnow?: boolean;
    };
    errors?: string[];
  };
  created_at: string;
}

interface SiloCategory {
  id: string;
  name: string;
  created_at: string;
}

const AutoBlogDashboard = () => {
  const [titles, setTitles] = useState<ArticleTitle[]>([]);
  const [logs, setLogs] = useState<GenerationLog[]>([]);
  const [siloCategories, setSiloCategories] = useState<SiloCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(true);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [newTitle, setNewTitle] = useState("");
  const [newSiloCategory, setNewSiloCategory] = useState<string>("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSiloCategory, setEditSiloCategory] = useState<string>("");
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchTitles();
    fetchLogs();
    fetchCategories();
  }, []);

  const fetchTitles = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from("article_titles")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setTitles(data || []);
    } catch (error: any) {
      console.error("Error fetching titles:", error);
      toast({
        title: "Error",
        description: "Failed to load article titles",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchLogs = async () => {
    try {
      setLogsLoading(true);
      const { data, error } = await supabase
        .from("article_generation_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;
      setLogs((data || []) as GenerationLog[]);
    } catch (error: any) {
      console.error("Error fetching logs:", error);
      toast({
        title: "Error",
        description: "Failed to load generation logs",
        variant: "destructive",
      });
    } finally {
      setLogsLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      setCategoriesLoading(true);
      const { data, error } = await supabase
        .from("silo_categories")
        .select("*")
        .order("name", { ascending: true });

      if (error) throw error;
      setSiloCategories(data || []);
    } catch (error: any) {
      console.error("Error fetching categories:", error);
      toast({
        title: "Error",
        description: "Failed to load silo categories",
        variant: "destructive",
      });
    } finally {
      setCategoriesLoading(false);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) {
      toast({
        title: "Validation Error",
        description: "Category name is required",
        variant: "destructive",
      });
      return;
    }

    try {
      const { error } = await supabase
        .from("silo_categories")
        .insert([{ name: newCategoryName.trim() }]);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Category created successfully",
      });

      setNewCategoryName("");
      fetchCategories();
    } catch (error: any) {
      console.error("Error creating category:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to create category",
        variant: "destructive",
      });
    }
  };

  const handleDeleteCategory = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to delete the category "${name}"? This will remove it from all articles using it.`)) return;

    try {
      // First, remove the category from all articles that use it
      await supabase
        .from("article_titles")
        .update({ silo_category: null })
        .eq("silo_category", name);

      // Then delete the category
      const { error } = await supabase
        .from("silo_categories")
        .delete()
        .eq("id", id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Category deleted successfully",
      });

      fetchCategories();
      fetchTitles(); // Refresh titles to update category references
    } catch (error: any) {
      console.error("Error deleting category:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete category",
        variant: "destructive",
      });
    }
  };

  const handleGenerateArticleNow = async () => {
    // Check if there are unprocessed titles
    const pendingTitles = titles.filter(t => !t.processed);
    if (pendingTitles.length === 0) {
      toast({
        title: "No Pending Titles",
        description: "Add at least one unprocessed title before generating an article.",
        variant: "destructive",
      });
      return;
    }

    setIsGenerating(true);
    toast({
      title: "Generating Article",
      description: "This may take 1-2 minutes. Please wait...",
    });

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;

      const response = await fetch(
        `${dataBaseUrl()}/functions/v1/generate-daily-article`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { "Authorization": `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({}),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Failed to generate article");
      }

      if (result.message === "No unprocessed titles found") {
        toast({
          title: "No Titles Available",
          description: `No unprocessed titles found. Scheduled silo: ${result.scheduled_silo}`,
          variant: "destructive",
        });
      } else if (result.success) {
        toast({
          title: result.status === "draft" ? "Article Draft Written" : "Article Generated Successfully!",
          description: result.status === "draft"
            ? `"${result.title}" is a draft. Open it under Blog, read it and publish it there.`
            : `"${result.title}" has been published. Translations will follow in 2 hours.`,
        });
        // Refresh the lists
        fetchTitles();
        fetchLogs();
      } else {
        throw new Error(result.error || "Unknown error occurred");
      }
    } catch (error: any) {
      console.error("Error generating article:", error);
      toast({
        title: "Generation Failed",
        description: error.message || "Failed to generate article. Check the logs for details.",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddTitle = async () => {
    if (!newTitle.trim()) {
      toast({
        title: "Validation Error",
        description: "Title is required",
        variant: "destructive",
      });
      return;
    }

    try {
      const { error } = await supabase.from("article_titles").insert([
        {
          title: newTitle.trim(),
          silo_category: newSiloCategory || null,
        },
      ]);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Title added successfully",
      });

      setNewTitle("");
      setNewSiloCategory("");
      fetchTitles();
    } catch (error: any) {
      console.error("Error adding title:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to add title",
        variant: "destructive",
      });
    }
  };

  const handleEdit = (title: ArticleTitle) => {
    setEditingId(title.id);
    setEditTitle(title.title);
    setEditSiloCategory(title.silo_category || "");
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editTitle.trim()) {
      toast({
        title: "Validation Error",
        description: "Title is required",
        variant: "destructive",
      });
      return;
    }

    try {
      const { error } = await supabase
        .from("article_titles")
        .update({
          title: editTitle.trim(),
          silo_category: editSiloCategory || null,
        })
        .eq("id", editingId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Title updated successfully",
      });

      setEditingId(null);
      setEditTitle("");
      setEditSiloCategory("");
      fetchTitles();
    } catch (error: any) {
      console.error("Error updating title:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to update title",
        variant: "destructive",
      });
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this title?")) return;

    try {
      const { error } = await supabase.from("article_titles").delete().eq("id", id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Title deleted successfully",
      });

      fetchTitles();
    } catch (error: any) {
      console.error("Error deleting title:", error);
      toast({
        title: "Error",
        description: "Failed to delete title",
        variant: "destructive",
      });
    }
  };

  const handleResetTitleStatus = async (id: string) => {
    if (!window.confirm("Are you sure you want to reset this title status to pending? This will remove the processed date.")) return;

    try {
      const { error } = await supabase
        .from("article_titles")
        .update({
          processed: false,
          processed_at: null,
        })
        .eq("id", id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Title status reset to pending",
      });

      fetchTitles();
    } catch (error: any) {
      console.error("Error resetting title status:", error);
      toast({
        title: "Error",
        description: "Failed to reset title status",
        variant: "destructive",
      });
    }
  };

  const handleClearLogs = async () => {
    if (!window.confirm("Are you sure you want to clear all generation logs? This action cannot be undone.")) return;

    try {
      // Delete all logs by selecting all IDs first, then deleting
      const { data: allLogs } = await supabase
        .from("article_generation_logs")
        .select("id");

      if (allLogs && allLogs.length > 0) {
        const { error } = await supabase
          .from("article_generation_logs")
          .delete()
          .in("id", allLogs.map(log => log.id));

        if (error) throw error;
      }

      toast({
        title: "Success",
        description: "All logs cleared successfully",
      });

      fetchLogs();
    } catch (error: any) {
      console.error("Error clearing logs:", error);
      toast({
        title: "Error",
        description: "Failed to clear logs",
        variant: "destructive",
      });
    }
  };

  const getLanguageFlag = (lang: string) => {
    const flags: Record<string, string> = {
      en: "🇬🇧",
      de: "🇩🇪",
      fr: "🇫🇷",
      es: "🇪🇸",
      it: "🇮🇹",
      nl: "🇳🇱",
      pl: "🇵🇱",
      sv: "🇸🇪",
      da: "🇩🇰",
      fi: "🇫🇮",
      cs: "🇨🇿",
      hu: "🇭🇺",
      pt: "🇵🇹",
      nb: "🇳🇴",
    };
    return flags[lang] || lang.toUpperCase();
  };

  const LANGUAGES = [
    "en", "de", "fr", "es", "it", "nl", "pl", "sv", "da", "fi", "cs", "hu", "pt", "nb"
  ];

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4 animate-fade-in">
        <div className="flex flex-col sm:flex-row justify-between sm:items-end gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Sparkles className="h-5 w-5" /></span>
              Auto-Blog Dashboard
            </h1>
            <p className="mt-1 text-mh-muted">
              Manage article titles and view automated generation reports.
            </p>
          </div>
          <Button 
            onClick={handleGenerateArticleNow} 
            disabled={isGenerating}
            className="h-10 rounded-lg bg-mh-teal px-5 font-bold text-white hover:bg-[#075985]"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-2" />
                Generate Article Now
              </>
            )}
          </Button>
        </div>

        <Tabs defaultValue="titles" className="space-y-4">
          <TabsList className={TABS_LIST}>
            <TabsTrigger value="titles" className={TAB_CLASS}>Title Manager</TabsTrigger>
            <TabsTrigger value="logs" className={TAB_CLASS}>Daily Generation Summary</TabsTrigger>
          </TabsList>

          <TabsContent value="titles" className="space-y-4">
            {/* The daily run takes the oldest pending title. With none it writes nothing, and nothing looks broken. */}
            {!loading && titles.length > 0 && titles.every((x) => x.processed) && (
              <div role="status" data-testid="no-titles-left" className="rounded-[10px] border border-[#FCD34D] bg-[#FFFBEB] p-4 text-sm text-[#92400E]">
                <strong className="font-bold">No titles left, so no articles are written.</strong> Add titles below: the daily run takes the oldest pending one each morning (07:00 UTC).
              </div>
            )}
            {/* Topic input: questions from the website assistant; nothing without one */}
            <ChatQuestionList />
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Add New Title</CardTitle>
                <CardDescription className="text-[13px] text-[#64748B]">
                  Add article titles to the queue for automated generation.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                <div className="space-y-2">
                  <Label htmlFor="title">Article Title</Label>
                  <Input
                    id="title"
                    placeholder="Enter article title..."
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        handleAddTitle();
                      }
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="silo">Silo Category (Optional)</Label>
                  <div className="flex gap-2">
                    <Select value={newSiloCategory || "none"} onValueChange={(value) => setNewSiloCategory(value === "none" ? "" : value)}>
                      <SelectTrigger id="silo" className="h-10 flex-1 rounded-lg">
                        <SelectValue placeholder="Select silo category" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {siloCategories.map((category) => (
                          <SelectItem key={category.id} value={category.name}>
                            {category.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsCategoryDialogOpen(true)}
                      className="flex h-10 items-center gap-2 rounded-lg font-bold"
                    >
                      <Settings className="h-4 w-4" />
                      Manage
                    </Button>
                  </div>
                </div>
                <Button onClick={handleAddTitle} className="flex h-10 items-center gap-2 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">
                  <Plus className="h-4 w-4" />
                  Add Title
                </Button>
              </CardContent>
            </Card>

            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Article Titles</CardTitle>
                <CardDescription className="text-[13px] text-[#64748B]">
                  Manage your article title queue. Processed titles are shown in gray.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table className={DASH_TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead>Silo Category</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Processed At</TableHead>
                      <TableHead className="!text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                          Loading titles...
                        </TableCell>
                      </TableRow>
                    ) : titles.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                          <div className="flex flex-col items-center justify-center">
                            <span className="mb-3 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><FileText className="h-5 w-5" /></span>
                            <p>No titles found. Add your first title above.</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      titles.map((title) => (
                        <TableRow
                          key={title.id}
                          className={title.processed ? "opacity-60" : ""}
                        >
                          <TableCell className="font-semibold !text-mh-graphite">
                            {editingId === title.id ? (
                              <Input
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="w-full"
                              />
                            ) : (
                              <div className="flex items-center gap-2">
                                {title.processed && (
                                  <Check className="h-4 w-4 text-mh-ok" />
                                )}
                                {title.title}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            {editingId === title.id ? (
                              <Select
                                value={editSiloCategory || "none"}
                                onValueChange={(value) => setEditSiloCategory(value === "none" ? "" : value)}
                              >
                                <SelectTrigger className="w-[150px]">
                                  <SelectValue placeholder="None" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">None</SelectItem>
                                  {siloCategories.map((category) => (
                                    <SelectItem key={category.id} value={category.name}>
                                      {category.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              title.silo_category ? (
                                <Badge variant="outline" className="rounded-full border-mh-rule bg-white font-semibold">{title.silo_category}</Badge>
                              ) : (
                                <span className="text-mh-muted">—</span>
                              )
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={title.processed ? "secondary" : "default"}
                              className={title.processed ? PILL_NEUTRAL : PILL_INFO}
                            >
                              {title.processed ? "Processed" : "Pending"}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-mh-muted text-sm">
                            {title.processed_at
                              ? format(new Date(title.processed_at), "MMM dd, yyyy HH:mm")
                              : "—"}
                          </TableCell>
                          <TableCell className="!text-right">
                            {editingId === title.id ? (
                              <div className="flex justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={handleSaveEdit}
                                >
                                  Save
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditingId(null);
                                    setEditTitle("");
                                    setEditSiloCategory("");
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <div className="flex justify-end gap-2">
                                {title.processed ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-mh-teal hover:text-[#075985] hover:bg-mh-tint"
                                    onClick={() => handleResetTitleStatus(title.id)}
                                    title="Reset to Pending"
                                  >
                                    <RotateCcw className="h-4 w-4" />
                                  </Button>
                                ) : (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleEdit(title)}
                                      title="Edit"
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-mh-problem hover:text-mh-problem hover:bg-[#FEF2F2]"
                                      onClick={() => handleDelete(title.id)}
                                      title="Delete"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="logs" className="space-y-4">
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Daily Generation Summary</CardTitle>
                    <CardDescription className="text-[13px] text-[#64748B]">
                      Recent automated article generation runs and their status.
                    </CardDescription>
                  </div>
                  {logs.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClearLogs}
                      className="flex items-center gap-2 text-mh-problem hover:text-mh-problem hover:bg-[#FEF2F2]"
                    >
                      <X className="h-4 w-4" />
                      Clear History
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table className={DASH_TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>Translations</TableHead>
                      <TableHead>Indexing</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logsLoading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                          Loading logs...
                        </TableCell>
                      </TableRow>
                    ) : logs.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                          <div className="flex flex-col items-center justify-center">
                            <span className="mb-3 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><FileText className="h-5 w-5" /></span>
                            <p>No generation logs found yet.</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      logs.map((log) => {
                        const translations = log.summary_data.translations || {};
                        const translationCount = Object.keys(translations).length;
                        const successCount = Object.values(translations).filter(
                          (t) => t.success
                        ).length;
                        const indexing = log.summary_data.indexing || {};
                        const hasErrors = log.summary_data.errors && log.summary_data.errors.length > 0;

                        return (
                          <TableRow key={log.id}>
                            <TableCell className="whitespace-nowrap font-mono text-mh-muted text-sm">
                              {format(new Date(log.created_at), "MMM dd, yyyy HH:mm")}
                            </TableCell>
                            <TableCell className="font-semibold !text-mh-graphite">
                              {log.summary_data.title || "N/A"}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {Object.entries(translations).map(([lang, data]) => (
                                  <Badge
                                    key={lang}
                                    variant={data.success ? "default" : "destructive"}
                                    className={`font-mono text-xs ${data.success ? PILL_OK : PILL_BAD}`}
                                  >
                                    {getLanguageFlag(lang)} {lang.toUpperCase()}
                                  </Badge>
                                ))}
                                {translationCount === 0 && (
                                  <span className="text-mh-muted text-sm">None</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-2">
                                <Badge
                                  variant={indexing.google ? "default" : "secondary"}
                                  className={`text-xs ${indexing.google ? PILL_OK : PILL_NEUTRAL}`}
                                >
                                  Google {indexing.google ? <Check aria-label="indexed" className="ml-1 h-3 w-3" /> : <span aria-label="not indexed" className="ml-1">—</span>}
                                </Badge>
                                <Badge
                                  variant={indexing.indexnow ? "default" : "secondary"}
                                  className={`text-xs ${indexing.indexnow ? PILL_OK : PILL_NEUTRAL}`}
                                >
                                  IndexNow {indexing.indexnow ? <Check aria-label="submitted" className="ml-1 h-3 w-3" /> : <span aria-label="not submitted" className="ml-1">—</span>}
                                </Badge>
                              </div>
                            </TableCell>
                            <TableCell>
                              {hasErrors ? (
                                <Badge variant="destructive" className={PILL_BAD}>Errors</Badge>
                              ) : successCount === translationCount && translationCount > 0 ? (
                                <Badge variant="default" className={PILL_OK}>Success</Badge>
                              ) : (
                                <Badge variant="secondary" className={PILL_WARN}>Partial</Badge>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Category Management Dialog */}
        <Dialog open={isCategoryDialogOpen} onOpenChange={setIsCategoryDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Manage Silo Categories</DialogTitle>
              <DialogDescription>
                Create and delete silo categories for organizing your articles.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-category">Create New Category</Label>
                <div className="flex gap-2">
                  <Input
                    id="new-category"
                    placeholder="Enter category name..."
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        handleCreateCategory();
                      }
                    }}
                  />
                  <Button onClick={handleCreateCategory} className="flex items-center gap-2 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">
                    <Plus className="h-4 w-4" />
                    Add
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Existing Categories</Label>
                {categoriesLoading ? (
                  <p className="text-sm text-mh-muted">Loading categories...</p>
                ) : siloCategories.length === 0 ? (
                  <p className="text-sm text-mh-muted">No categories yet. Create your first one above.</p>
                ) : (
                  <div className="divide-y divide-mh-rule rounded-lg border border-mh-rule">
                    {siloCategories.map((category) => (
                      <div
                        key={category.id}
                        className="flex items-center justify-between p-3 hover:bg-mh-paper"
                      >
                        <span className="font-semibold text-mh-graphite">{category.name}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-mh-problem hover:text-mh-problem hover:bg-[#FEF2F2]"
                          onClick={() => handleDeleteCategory(category.id, category.name)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsCategoryDialogOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </PersistentDashboardLayout>
  );
};

export default AutoBlogDashboard;

