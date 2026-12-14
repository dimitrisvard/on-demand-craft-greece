import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Customer } from "@/types/customer";
import { format } from "date-fns";
import { 
  Building,
  Mail,
  Phone,
  MapPin,
  Calendar,
  FileText,
  User,
  Briefcase,
  X,
  Edit
} from "lucide-react";
import { CustomerRFQsList } from "./CustomerRFQsList";
import { CustomerOrdersList } from "./CustomerOrdersList";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CARD, MONO, pill } from "@/components/dashboard/orders/opsStyles";

interface CustomerDetailsPanelProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (customer: Customer) => void;
}

export const CustomerDetailsPanel = ({ customer, isOpen, onClose, onEdit }: CustomerDetailsPanelProps) => {
  const [isRFQsListOpen, setIsRFQsListOpen] = useState(false);
  const [isOrdersListOpen, setIsOrdersListOpen] = useState(false);

  const getStatusColor = (status: string | undefined) => {
    if (!status) return pill("slate");
    
    switch (status) {
      case "lead":
        return pill("violet");
      case "prospect":
        return pill("amber");
      case "active":
        return pill("green");
      case "inactive":
        return pill("slate");
      default:
        return pill("slate");
    }
  };

  const getFormattedDate = (dateString: string | undefined) => {
    if (!dateString) return "N/A";
    try {
      return format(new Date(dateString), "MMM d, yyyy");
    } catch {
      return "Invalid Date";
    }
  };

  if (!customer) {
    return null;
  }

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-7xl max-h-[95vh] overflow-y-auto w-[95vw]">
          <DialogHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal">
                <Building className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="mb-1 text-xl font-extrabold tracking-[-0.02em] text-mh-graphite">{customer.company_name}</DialogTitle>
                <Badge className={getStatusColor(customer.status)}>
                  {customer.status?.charAt(0).toUpperCase() + customer.status?.slice(1)}
                </Badge>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(customer)}
                  className="flex items-center gap-2"
                >
                  <Edit className="h-4 w-4" />
                  Edit
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onClose}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            {/* Professional Tabs */}
            <Tabs defaultValue="details" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="details" className="flex items-center gap-2">
                  <User className="h-4 w-4" />
                  Details
                </TabsTrigger>
                <TabsTrigger value="rfqs" className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  RFQs
                </TabsTrigger>
                <TabsTrigger value="orders" className="flex items-center gap-2">
                  <Briefcase className="h-4 w-4" />
                  Orders
                </TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Contact Information */}
                  <Card className={`${CARD} shadow-none`}>
                    <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                      <CardTitle className="flex items-center gap-2 text-[15px] font-bold text-mh-graphite">
                        <User className="h-4 w-4 text-mh-teal" aria-hidden="true" />
                        Contact Information
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 px-4 pt-4">
                      <div className="flex items-center space-x-3">
                        <User className="h-4 w-4 text-slate-500" />
                        <div>
                          <p className="text-sm font-medium">
                            {customer.first_name} {customer.last_name}
                          </p>
                          <p className="text-xs text-slate-500">{customer.position || "Position not specified"}</p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3">
                        <Mail className="h-4 w-4 text-slate-500" />
                        <p className="text-sm text-mh-graphite [overflow-wrap:anywhere]">{customer.email}</p>
                      </div>

                      <div className="flex items-center space-x-3">
                        <Phone className="h-4 w-4 text-slate-500" />
                        <p className={`text-sm text-mh-graphite ${customer.phone ? MONO : ''}`}>{customer.phone || "Phone not provided"}</p>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Company Information */}
                  <Card className={`${CARD} shadow-none`}>
                    <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                      <CardTitle className="flex items-center gap-2 text-[15px] font-bold text-mh-graphite">
                        <Building className="h-4 w-4 text-mh-teal" aria-hidden="true" />
                        Company Information
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 px-4 pt-4">
                      <div className="flex items-center space-x-3">
                        <Building className="h-4 w-4 text-slate-500" />
                        <div>
                          <p className="text-sm font-medium">VAT/Tax ID</p>
                          <p className={`text-sm text-mh-muted ${customer.vat_tax_id ? MONO : ''}`}>{customer.vat_tax_id || "Not provided"}</p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3">
                        <MapPin className="h-4 w-4 text-slate-500" />
                        <div>
                          <p className="text-sm font-medium">Address</p>
                          <p className="text-sm text-mh-muted">
                            {customer.street_address ? (
                              <>
                                {customer.street_address}<br />
                                {customer.city}, {customer.zip_code}<br />
                                {customer.country}
                              </>
                            ) : (
                              "Address not provided"
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3">
                        <Calendar className="h-4 w-4 text-slate-500" />
                        <div>
                          <p className="text-sm font-medium">Created</p>
                          <p className={`text-sm text-mh-muted ${MONO}`}>{getFormattedDate(customer.created_at)}</p>
                        </div>
                      </div>

                      {customer.updated_at && customer.updated_at !== customer.created_at && (
                        <div className="flex items-center space-x-3">
                          <Calendar className="h-4 w-4 text-slate-500" />
                          <div>
                            <p className="text-sm font-medium">Last Updated</p>
                            <p className={`text-sm text-mh-muted ${MONO}`}>{getFormattedDate(customer.updated_at)}</p>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="rfqs" className="space-y-4">
                <Card className={`${CARD} shadow-none`}>
                  <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                    <CardTitle className="flex items-center gap-2 text-[15px] font-bold text-mh-graphite">
                      <FileText className="h-4 w-4 text-mh-teal" aria-hidden="true" />
                      Customer RFQs
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-4">
                    <CustomerRFQsList
                      customerId={customer.id}
                      isOpen={true}
                      onClose={() => {}}
                      embedded={true}
                    />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="orders" className="space-y-4">
                <Card className={`${CARD} shadow-none`}>
                  <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                    <CardTitle className="flex items-center gap-2 text-[15px] font-bold text-mh-graphite">
                      <Briefcase className="h-4 w-4 text-mh-teal" aria-hidden="true" />
                      Customer Orders
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-4">
                    <CustomerOrdersList
                      customerId={customer.id}
                      isOpen={true}
                      onClose={() => {}}
                      embedded={true}
                    />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        </DialogContent>
      </Dialog>

    </>
  );
};