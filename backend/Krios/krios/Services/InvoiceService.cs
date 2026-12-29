using Krios.Models.Krios;
using Krios.Utils;
using System.Data.Common;

namespace Krios.Services.Krios
{
    public class InvoiceService
    {
        private readonly IDbProvider dbprovider;
        private readonly IQueryBuilderProvider querybuilderprovider;
        private readonly RequestState requeststate;
        private readonly CustomerService customerService;
        private readonly OrganizationService organizationService;
        private readonly LoyaltyService loyaltyService;
        private readonly LoyaltyTransactionService loyaltyTransactionService;
        private readonly MembershipService membershipService;
        private readonly MembershipPlanService membershipPlanService;
        private readonly MembershipUsageService membershipUsageService;
        private readonly ServiceService serviceService;
        private readonly StaffService staffService;
        private readonly CommissionService commissionService;
        private readonly AppointmentService appointmentService;
        private readonly WheelSpinService wheelSpinService;
        private readonly WheelSegmentService wheelSegmentService;
        private readonly ScratchPlayService scratchPlayService;
        private readonly ScratchPrizeService scratchPrizeService;
        private readonly CouponService couponService;
        private readonly InventoryService inventoryService;
        private readonly InventoryStockService inventoryStockService;
        private readonly FranchiseService franchiseService;
        private static bool invoiceDiscountColumnsReady;
        private static bool invoiceClientRequestColumnReady;

        public InvoiceService(
            IDbProvider dbprovider,
            IQueryBuilderProvider querybuilderprovider,
            RequestState requeststate,
            CustomerService customerService,
            OrganizationService organizationService,
            LoyaltyService loyaltyService,
            LoyaltyTransactionService loyaltyTransactionService,
            MembershipService membershipService,
            MembershipPlanService membershipPlanService,
            MembershipUsageService membershipUsageService,
            ServiceService serviceService,
            StaffService staffService,
            CommissionService commissionService,
            AppointmentService appointmentService,
            WheelSpinService wheelSpinService,
            WheelSegmentService wheelSegmentService,
            ScratchPlayService scratchPlayService,
            ScratchPrizeService scratchPrizeService,
            CouponService couponService,
            InventoryService inventoryService,
            InventoryStockService inventoryStockService,
            FranchiseService franchiseService)
        {
            this.dbprovider = dbprovider;
            this.querybuilderprovider = querybuilderprovider;
            this.requeststate = requeststate;
            this.customerService = customerService;
            this.organizationService = organizationService;
            this.loyaltyService = loyaltyService;
            this.loyaltyTransactionService = loyaltyTransactionService;
            this.membershipService = membershipService;
            this.membershipPlanService = membershipPlanService;
            this.membershipUsageService = membershipUsageService;
            this.serviceService = serviceService;
            this.staffService = staffService;
            this.commissionService = commissionService;
            this.appointmentService = appointmentService;
            this.wheelSpinService = wheelSpinService;
            this.wheelSegmentService = wheelSegmentService;
            this.scratchPlayService = scratchPlayService;
            this.scratchPrizeService = scratchPrizeService;
            this.couponService = couponService;
            this.inventoryService = inventoryService;
            this.inventoryStockService = inventoryStockService;
            this.franchiseService = franchiseService;
        }

        public async Task<List<Invoice>> Select(InvoiceSelectReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await SelectTransaction(db, req);
        }

        public async Task<List<Invoice>> SelectTransaction(IDb db, InvoiceSelectReq req)
        {
            await EnsureInvoiceDiscountColumns(db);
            await InvoiceNumbering.EnsureSchema(db);
            var query = @"
                SELECT id, ""orgId"", ""locationId"", customer, outlet, date, items, subtotal, discount,
                       ""membershipDiscount"", ""couponDiscount"", ""rewardDiscount"", ""pointsValue"",
                       ""gstRate"", tax, total, payment, status, createdby, createdon, updatedby, updatedon, ""customerId"", ""membershipId"", " + InvoiceNoSelectExpr() + @"
                FROM invoices
            ";

            var qb = querybuilderprovider.GetQueryBuilder(query);

            if (req.id > 0)
                qb.AddParameter("id", "=", "id", req.id, DbTypes.Types.Long);
            if (req.orgId > 0)
                qb.AddParameter(@"""orgId""", "=", "orgId", req.orgId, DbTypes.Types.Long);
            if (req.locationId > 0)
                qb.AddParameter(@"""locationId""", "=", "locationId", req.locationId, DbTypes.Types.Long);

            if (!string.IsNullOrWhiteSpace(req.status))
                qb.AddParameter("status", "=", "status", req.status, DbTypes.Types.String);
            else
                qb.AddParameter("status", "<>", "status", "Inactive", DbTypes.Types.String);
            qb.AddOrderBy(QueryBuilder.Order.DESC, "id");
            var command = qb.GetCommand(db);

            var result = new List<Invoice>();
            try
            {
                using DbDataReader reader = await db.Execute(command);
                while (await reader.ReadAsync())
                    result.Add(Map(reader));
            }
            catch (Exception ex) when (InvoiceNumbering.InvoiceNoColumnAvailable && InvoiceNumbering.IsUndefinedColumn(ex))
            {
                // invoiceNo missing on this database: read invoices without it (display falls back to INV-{id}).
                result.Clear();
                var fallback = BuildSelectCommand(db, req, query.Replace(InvoiceNoSelectExpr(), InvoiceNoSelectExpr(false)));
                using DbDataReader reader = await db.Execute(fallback);
                while (await reader.ReadAsync())
                    result.Add(Map(reader));
            }

            return result;
        }

        public async Task<Invoice> Insert(Invoice entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await InvoiceNumbering.EnsureSchema(db);
            // Number allocation and insert commit together.
            await db.BeginTransaction();
            try
            {
                await InsertTransaction(db, entity);
                await db.CommitTransaction();
            }
            catch
            {
                await db.RollbackTransaction();
                throw;
            }
            return entity;
        }

        public async Task InsertTransaction(IDb db, Invoice entity)
        {
            await EnsureInvoiceDiscountColumns(db);
            await EnsureInvoiceClientRequestColumn(db);
            await InvoiceNumbering.AssignBeforeInsert(db, entity);
            var withNo = InvoiceNumbering.InvoiceNoColumnAvailable;
            var query = @"
                INSERT INTO invoices (
                    ""orgId"", ""locationId"", customer, outlet, date, items, subtotal, discount,
                    ""membershipDiscount"", ""couponDiscount"", ""rewardDiscount"", ""pointsValue"",
                    ""gstRate"", tax, total, payment, status, createdby, createdon, updatedby, updatedon, ""customerId"", ""membershipId"", ""clientRequestId""" + (withNo ? @", ""invoiceNo""" : "") + @"
                )
                VALUES (
                    @orgId, @locationId, @customer, @outlet, @date, @items, @subtotal, @discount,
                    @membershipDiscount, @couponDiscount, @rewardDiscount, @pointsValue,
                    @gstRate, @tax, @total, @payment, @status, @createdby, @createdon, @updatedby, @updatedon, @customerId, @membershipId, @clientRequestId" + (withNo ? ", @invoiceNo" : "") + @"
                )
                RETURNING id;
            ";

            var today = DateTime.UtcNow.Date;
            var actor = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
            entity.status = string.IsNullOrWhiteSpace(entity.status) ? "Active" : entity.status;
            if (entity.createdon == null) entity.createdon = today;
            if (entity.updatedon == null) entity.updatedon = today;
            if (string.IsNullOrWhiteSpace(entity.createdby)) entity.createdby = actor;
            if (string.IsNullOrWhiteSpace(entity.updatedby)) entity.updatedby = actor;

            var cmd = db.GetCommand(query);
            Bind(cmd, db, entity, includeId: false);

            using (var reader = await db.Execute(cmd))
            {
                if (await reader.ReadAsync())
                    entity.id = Convert.ToInt64(reader["id"]);
            }
            await InvoiceNumbering.StoreLegacyNumber(db, entity);
        }

        public async Task<Invoice> Update(Invoice entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await UpdateTransaction(db, entity);
            return entity;
        }

        public async Task<bool> UpdateTransaction(IDb db, Invoice entity)
        {
            await EnsureInvoiceDiscountColumns(db);
            const string query = @"
                UPDATE invoices SET
                    ""orgId"" = @orgId,
                    ""locationId"" = @locationId,
                    customer = @customer,
                    outlet = @outlet,
                    date = @date,
                    items = @items,
                    subtotal = @subtotal,
                    discount = @discount,
                    ""membershipDiscount"" = @membershipDiscount,
                    ""couponDiscount"" = @couponDiscount,
                    ""rewardDiscount"" = @rewardDiscount,
                    ""pointsValue"" = @pointsValue,
                    ""gstRate"" = @gstRate,
                    tax = @tax,
                    total = @total,
                    payment = @payment,
                    status = @status,
                    createdby = @createdby,
                    createdon = @createdon,
                    updatedby = @updatedby,
                    updatedon = @updatedon,
                    ""customerId"" = @customerId,
                    ""membershipId"" = @membershipId
                WHERE id = @id
            ";

            
            entity.updatedon = DateTime.UtcNow.Date;
            entity.updatedby = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : entity.updatedby;
            var cmd = db.GetCommand(query);
            Bind(cmd, db, entity, includeId: true);
            return await db.ExecuteNonQuery(cmd) > 0;
        }

        public async Task<bool> Delete(InvoiceDeleteReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await DeleteTransaction(db, req);
        }

        public async Task<bool> DeleteTransaction(IDb db, InvoiceDeleteReq req)
        {
            const string query = @"
                UPDATE invoices
                SET status = 'Inactive',
                    updatedby = @updatedby,
                    updatedon = @updatedon
                WHERE id = @id
            ";
            
            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = req.id;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value =
                requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = DateTime.UtcNow.Date;
            return await db.ExecuteNonQuery(cmd) > 0;
        }

        public async Task<InvoiceQuoteRes> Quote(InvoiceQuoteReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await QuoteTransaction(db, req);
        }

        public async Task<InvoiceCompleteSaleRes> CompleteSale(InvoiceCompleteSaleReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await db.BeginTransaction();
            try
            {
                var clientKey = (req.clientRequestId ?? "").Trim();
                if (!string.IsNullOrEmpty(clientKey) && req.orgId > 0)
                {
                    var prior = await FindByClientRequestIdTransaction(db, req.orgId, clientKey);
                    if (prior != null)
                    {
                        var priorQuote = await QuoteTransaction(db, req);
                        await db.RollbackTransaction();
                        return new InvoiceCompleteSaleRes
                        {
                            invoice = prior,
                            quote = priorQuote,
                            pointsAfter = await LoyaltyTransactionService.GetCustomerPoints(db, req.customerId),
                        };
                    }
                }

                var quote = await QuoteTransaction(db, req);
                if (!string.IsNullOrWhiteSpace(quote.errorMessage))
                {
                    await db.RollbackTransaction();
                    return new InvoiceCompleteSaleRes { quote = quote, errorMessage = quote.errorMessage };
                }

                var today = DateTime.UtcNow.Date;
                var customerRows = await customerService.SelectTransaction(db, new CustomerSelectReq { id = req.customerId, orgId = req.orgId });
                var customer = customerRows.FirstOrDefault();
                if (customer == null)
                {
                    await db.RollbackTransaction();
                    return new InvoiceCompleteSaleRes { errorMessage = "Customer not found" };
                }

                var effLocation = req.locationId > 0 ? req.locationId : customer.locationId;

                var availabilityLines = req.lines.Select(l => new InventoryAvailabilityLine
                {
                    id = l.id,
                    kind = l.kind,
                    name = l.name,
                    qty = l.qty,
                }).ToList();
                var stockCheck = await inventoryStockService.ValidateForSaleTransaction(db, req.orgId, effLocation, availabilityLines);
                if (!stockCheck.ok)
                {
                    await db.RollbackTransaction();
                    return new InvoiceCompleteSaleRes { quote = quote, errorMessage = stockCheck.errorMessage };
                }

                if (req.appointmentId > 0)
                {
                    var appts = await appointmentService.SelectTransaction(db, new AppointmentSelectReq { id = req.appointmentId });
                    var appt = appts.FirstOrDefault();
                    if (appt != null && string.Equals(appt.status, "Completed", StringComparison.OrdinalIgnoreCase))
                    {
                        await db.RollbackTransaction();
                        return new InvoiceCompleteSaleRes { errorMessage = "This appointment is already billed" };
                    }
                }

                var invoice = new Invoice
                {
                    orgId = req.orgId,
                    locationId = effLocation,
                    customerId = req.customerId,
                    customer = customer.name,
                    outlet = req.outletName,
                    date = today,
                    items = string.Join(", ", req.lines.Select(l => $"{l.name} x{l.qty} @{l.price}")),
                    subtotal = quote.subtotal,
                    discount = quote.otherDiscount,
                    membershipDiscount = quote.membershipDiscount,
                    couponDiscount = quote.couponDiscount,
                    rewardDiscount = quote.rewardDiscount,
                    pointsValue = quote.loyaltyValue,
                    gstRate = req.lines.FirstOrDefault()?.gstRate ?? req.defaultGstRate,
                    tax = quote.tax,
                    total = quote.total,
                    payment = req.payment,
                    status = "Paid",
                    membershipId = customer.membershipId,
                    clientRequestId = clientKey,
                };
                await InsertTransaction(db, invoice);

                var membershipSale = MembershipUsageRecorder.IsMembershipSale(req.lines);
                if (!membershipSale && quote.membershipDiscount > 0)
                    await RecordMembershipUsageTransaction(db, req, customer, invoice, effLocation, today);

                foreach (var line in req.lines.Where(l => l.staffId > 0 || !string.IsNullOrWhiteSpace(l.staff)))
                {
                    var staffRows = await staffService.SelectTransaction(db, new StaffSelectReq { orgId = req.orgId });
                    var person = staffRows.FirstOrDefault(s => s.id == line.staffId) ??
                                 staffRows.FirstOrDefault(s => string.Equals(s.name, line.staff, StringComparison.OrdinalIgnoreCase));
                    var rate = person?.commissionRate ?? line.commission;
                    var baseAmount = line.price * line.qty;
                    await commissionService.InsertTransaction(db, new Commission
                    {
                        orgId = req.orgId,
                        locationId = effLocation,
                        staffId = person?.id ?? line.staffId,
                        invoiceId = invoice.id,
                        serviceId = line.kind == "service" ? line.id : 0,
                        item = line.name,
                        type = line.kind == "service" ? "Service" : "Product",
                        baseAmount = baseAmount,
                        rate = rate,
                        amount = Math.Round(baseAmount * rate / 100m, 0),
                        date = today,
                        status = "Open",
                    });
                }

                if (quote.pointsRedeemApplied > 0)
                {
                    var separateRedeem = await customerService.SeparateCustomers(db, req.orgId);
                    var orgProfiles = await customerService.FindAllByPhone(db, req.orgId, customer.phone, separateRedeem ? (req.locationId > 0 ? req.locationId : customer.locationId) : 0);
                    if (orgProfiles.Count == 0) orgProfiles.Add(customer);
                    long remaining = quote.pointsRedeemApplied;
                    foreach (var profile in orgProfiles.OrderByDescending(c => c.points))
                    {
                        if (remaining <= 0) break;
                        var take = Math.Min(profile.points, remaining);
                        if (take <= 0) continue;
                        var redeemed = await loyaltyTransactionService.PostPointsTransaction(db, new LoyaltyPostPointsReq
                        {
                            orgId = req.orgId,
                            locationId = profile.locationId > 0 ? profile.locationId : effLocation,
                            customerId = profile.id,
                            type = "Redeem",
                            points = take,
                            source = "invoice",
                            referenceId = invoice.id,
                            invoiceId = invoice.id,
                            programId = quote.programId,
                            reason = "POS redemption",
                            allowDuplicate = true,
                        });
                        if (!redeemed.ok)
                        {
                            await db.RollbackTransaction();
                            return new InvoiceCompleteSaleRes { errorMessage = redeemed.errorMessage };
                        }
                        remaining -= take;
                    }
                }
                long runningPoints = await LoyaltyTransactionService.GetCustomerPoints(db, req.customerId);
                if (quote.pointsToEarn > 0)
                {
                    DateTime? expiresOn = quote.expiryMonths > 0 ? today.AddMonths((int)quote.expiryMonths) : null;
                    var earned = await loyaltyTransactionService.PostPointsTransaction(db, new LoyaltyPostPointsReq
                    {
                        orgId = req.orgId,
                        locationId = effLocation,
                        customerId = req.customerId,
                        type = "Earn",
                        points = quote.pointsToEarn,
                        source = "invoice",
                        referenceId = invoice.id,
                        invoiceId = invoice.id,
                        programId = quote.programId,
                        expiresOn = expiresOn,
                        reason = "POS purchase",
                    });
                    if (earned.ok) runningPoints = earned.balanceAfter;
                }

                // Buying a membership plan is not a service visit.
                if (!membershipSale)
                {
                    customer.lastVisit = today;
                    customer.totalVisits += 1;
                }
                customer.points = runningPoints;
                await customerService.UpdateTransaction(db, customer);

                if (req.rewards?.wheelSpinId > 0)
                {
                    if (!await wheelSpinService.RedeemAtPosTransaction(db, req.rewards.wheelSpinId, invoice.id))
                    {
                        await db.RollbackTransaction();
                        return new InvoiceCompleteSaleRes { errorMessage = "Wheel prize was already redeemed or is not available." };
                    }
                }
                if (req.rewards?.scratchPlayId > 0)
                {
                    if (!await scratchPlayService.RedeemAtPosTransaction(db, req.rewards.scratchPlayId, invoice.id))
                    {
                        await db.RollbackTransaction();
                        return new InvoiceCompleteSaleRes { errorMessage = "Scratch prize was already redeemed or is not available." };
                    }
                }

                await ClaimCouponCodesTransaction(db, req, invoice.id, effLocation);

                if (req.appointmentId > 0)
                    await appointmentService.CompleteForInvoiceTransaction(db, req.appointmentId, invoice.id);

                await inventoryStockService.IssueForSaleTransaction(db, new InventoryIssueForSaleReq
                {
                    orgId = req.orgId,
                    locationId = effLocation,
                    customerId = req.customerId,
                    invoiceId = invoice.id,
                    date = today,
                    lines = availabilityLines,
                });

                await db.CommitTransaction();
                return new InvoiceCompleteSaleRes
                {
                    invoice = invoice,
                    quote = quote,
                    pointsEarned = quote.pointsToEarn,
                    pointsAfter = runningPoints,
                };
            }
            catch (Exception ex)
            {
                await db.RollbackTransaction();
                return new InvoiceCompleteSaleRes { errorMessage = ex.Message };
            }
        }

        /// <summary>Writes membership visit-history rows (free services and membership discounts) for a paid bill.</summary>
        private async Task RecordMembershipUsageTransaction(
            IDb db, InvoiceCompleteSaleReq req, Customer customer, Invoice invoice, long locationId, DateTime today)
        {
            var memberships = await membershipService.SelectTransaction(db, new MembershipSelectReq { orgId = req.orgId });
            var mem = MembershipBenefitCalculator.ResolveLiveMembership(memberships, customer);
            if (mem == null) return;
            var plans = await membershipPlanService.SelectTransaction(db, new MembershipPlanSelectReq { orgId = req.orgId });
            var plan = plans.FirstOrDefault(p => p.id == mem.planId) ?? plans.FirstOrDefault(p => p.name == mem.plan);
            var services = await serviceService.SelectTransaction(db, new ServiceSelectReq { orgId = req.orgId });
            var usage = await membershipUsageService.SelectTransaction(db, new MembershipUsageSelectReq
            {
                orgId = req.orgId,
                customerId = customer.id,
            });
            var lines = MembershipUsageRecorder.Describe(mem, plan, usage, services, req.lines);
            foreach (var line in lines)
            {
                await membershipUsageService.InsertTransaction(db, new MembershipUsage
                {
                    orgId = req.orgId,
                    locationId = locationId,
                    customerId = customer.id,
                    membershipId = mem.id,
                    planId = plan?.id ?? mem.planId,
                    invoiceId = invoice.id,
                    serviceId = line.serviceId,
                    serviceName = line.serviceName,
                    quantity = line.quantity,
                    type = line.type,
                    benefitAmount = line.amount,
                    status = "Active",
                    usedOn = today,
                });
            }
        }

        public async Task<InvoiceRefundRes> Refund(InvoiceRefundReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await db.BeginTransaction();
            try
            {
                var rows = await SelectTransaction(db, new InvoiceSelectReq { id = req.id, orgId = req.orgId });
                var invoice = rows.FirstOrDefault();
                if (invoice == null)
                {
                    await db.RollbackTransaction();
                    return new InvoiceRefundRes { errorMessage = "Invoice not found" };
                }
                if (string.Equals(invoice.status, "Refunded", StringComparison.OrdinalIgnoreCase))
                {
                    await db.RollbackTransaction();
                    return new InvoiceRefundRes { errorMessage = "Already refunded" };
                }

                if (invoice.customerId > 0)
                {
                    await loyaltyTransactionService.ReverseForInvoiceTransaction(db, new LoyaltyReversalReq
                    {
                        orgId = invoice.orgId,
                        locationId = invoice.locationId,
                        customerId = invoice.customerId,
                        invoiceId = invoice.id,
                        reason = req.reason,
                    });
                }

                invoice.status = "Refunded";
                await UpdateTransaction(db, invoice);
                await MembershipUsageRecorder.EnsureSchema(db);
                var usageOff = db.GetCommand(@"
                    UPDATE ""membershipUsage"" SET status = 'Inactive', updatedon = @updatedon
                    WHERE ""invoiceId"" = @invoiceId AND ""orgId"" = @orgId");
                db.AddParameter(usageOff, "updatedon", DbTypes.Types.Date).Value = DateTime.UtcNow.Date;
                db.AddParameter(usageOff, "invoiceId", DbTypes.Types.Long).Value = invoice.id;
                db.AddParameter(usageOff, "orgId", DbTypes.Types.Long).Value = invoice.orgId;
                await db.ExecuteNonQuery(usageOff);
                await db.CommitTransaction();
                return new InvoiceRefundRes { success = true };
            }
            catch (Exception ex)
            {
                await db.RollbackTransaction();
                return new InvoiceRefundRes { errorMessage = ex.Message };
            }
        }

        private async Task<InvoiceQuoteRes> QuoteTransaction(IDb db, InvoiceQuoteReq req)
        {
            var res = new InvoiceQuoteRes();
            if (req.lines == null || req.lines.Count == 0)
            {
                res.errorMessage = "Add at least one line item";
                return res;
            }

            var customers = await customerService.SelectTransaction(db, new CustomerSelectReq { id = req.customerId, orgId = req.orgId });
            var customer = customers.FirstOrDefault();
            if (customer == null)
            {
                res.errorMessage = "Customer not found";
                return res;
            }
            var separateCustomers = await customerService.SeparateCustomers(db, req.orgId);
            var orgProfiles = await customerService.FindAllByPhone(db, req.orgId, customer.phone, separateCustomers ? (req.locationId > 0 ? req.locationId : customer.locationId) : 0);
            if (orgProfiles.Count == 0) orgProfiles.Add(customer);
            res.customerPoints = orgProfiles.Sum(c => c.points);

            var orgRows = await organizationService.SelectTransaction(db, new OrganizationSelectReq { orgId = req.orgId });
            var org = orgRows.FirstOrDefault();
            await ApplyOutletGstRules(db, req);
            var loyaltyPrograms = await loyaltyService.SelectTransaction(db, new LoyaltySelectReq { orgId = req.orgId });
            var rule = ResolveLoyaltyRule(loyaltyPrograms, org, req.locationId > 0 ? req.locationId : customer.locationId, customer.tier);
            res.programId = rule.programId;
            res.expiryMonths = rule.expiryMonths;

            decimal membershipDiscount = 0;
            var memberships = await membershipService.SelectTransaction(db, new MembershipSelectReq { orgId = req.orgId });
            var mem = MembershipBenefitCalculator.ResolveLiveMembership(memberships, customer);
            if (mem != null)
            {
                var plans = await membershipPlanService.SelectTransaction(db, new MembershipPlanSelectReq { orgId = req.orgId });
                var plan = plans.FirstOrDefault(p => p.id == mem.planId) ?? plans.FirstOrDefault(p => p.name == mem.plan);
                var services = await serviceService.SelectTransaction(db, new ServiceSelectReq { orgId = req.orgId });
                var usage = await membershipUsageService.SelectTransaction(db, new MembershipUsageSelectReq
                {
                    orgId = req.orgId,
                    customerId = customer.id,
                });
                membershipDiscount = MembershipBenefitCalculator.CalculateDiscount(mem, plan, usage, services, req.lines);
            }

            res.subtotal = req.lines.Sum(l => l.price * l.qty);
            res.otherDiscount = Math.Max(0, req.discount);
            res.membershipDiscount = membershipDiscount;

            decimal afterMember = Math.Max(0, res.subtotal - res.membershipDiscount - res.otherDiscount);
            var cartLines = req.lines.Select(l => (l.id, l.name, l.price, l.qty));

            decimal rewardTotal = 0;
            if (req.rewards?.wheelSpinId > 0)
            {
                var spins = await wheelSpinService.SelectTransaction(db, new WheelSpinSelectReq { id = req.rewards.wheelSpinId });
                var spin = spins.FirstOrDefault();
                if (spin != null && string.Equals(spin.status, "Pending", StringComparison.OrdinalIgnoreCase))
                {
                    var prizeType = spin.rewardType;
                    var prizeValue = spin.rewardValue;
                    var prizeLabel = spin.label;
                    long prizeServiceId = 0;
                    if (spin.segmentId > 0)
                    {
                        var segments = await wheelSegmentService.SelectTransaction(db, new WheelSegmentSelectReq { id = spin.segmentId });
                        var segment = segments.FirstOrDefault();
                        if (segment != null)
                        {
                            if (string.IsNullOrWhiteSpace(prizeType)) prizeType = segment.prizeType;
                            if (prizeValue <= 0) prizeValue = segment.prizeValue;
                            if (string.IsNullOrWhiteSpace(prizeLabel)) prizeLabel = segment.label;
                            prizeServiceId = segment.serviceId;
                        }
                    }
                    if (prizeServiceId <= 0
                        && (string.Equals(prizeType, "Free service", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(prizeType, "Free item", StringComparison.OrdinalIgnoreCase)))
                        prizeServiceId = prizeValue;
                    var amount = Math.Min(PrizeDiscount.Amount(prizeType, prizeValue, prizeLabel, afterMember, cartLines, prizeServiceId), afterMember);
                    if (amount > 0)
                    {
                        res.rewardLines.Add(new InvoiceDiscountLine { label = $"Wheel · {prizeLabel}", amount = amount });
                        rewardTotal += amount;
                    }
                }
            }

            if (req.rewards?.scratchPlayId > 0)
            {
                var plays = await scratchPlayService.SelectTransaction(db, new ScratchPlaySelectReq { id = req.rewards.scratchPlayId });
                var play = plays.FirstOrDefault();
                if (play != null && string.Equals(play.status, "Pending", StringComparison.OrdinalIgnoreCase))
                {
                    var prizeType = play.rewardType;
                    var prizeValue = play.rewardValue;
                    var prizeLabel = play.label;
                    long prizeServiceId = 0;
                    if (play.prizeId > 0)
                    {
                        var prizes = await scratchPrizeService.SelectTransaction(db, new ScratchPrizeSelectReq { id = play.prizeId });
                        var prize = prizes.FirstOrDefault();
                        if (prize != null)
                        {
                            if (string.IsNullOrWhiteSpace(prizeType)) prizeType = prize.prizeType;
                            if (prizeValue <= 0) prizeValue = prize.prizeValue;
                            if (string.IsNullOrWhiteSpace(prizeLabel)) prizeLabel = prize.label;
                            prizeServiceId = prize.serviceId;
                        }
                    }
                    if (prizeServiceId <= 0
                        && (string.Equals(prizeType, "Free service", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(prizeType, "Free item", StringComparison.OrdinalIgnoreCase)))
                        prizeServiceId = prizeValue;
                    var amount = Math.Min(PrizeDiscount.Amount(prizeType, prizeValue, prizeLabel, afterMember - rewardTotal, cartLines, prizeServiceId), afterMember - rewardTotal);
                    if (amount > 0)
                    {
                        res.rewardLines.Add(new InvoiceDiscountLine { label = $"Scratch · {prizeLabel}", amount = amount });
                        rewardTotal += amount;
                    }
                }
            }
            res.rewardDiscount = rewardTotal;

            decimal afterRewards = Math.Max(0, afterMember - rewardTotal);
            res.couponDiscount = await ComputeCouponDiscount(db, req, afterRewards);
            decimal afterCoupons = Math.Max(0, afterRewards - res.couponDiscount);

            long maxPts = rule.rupeesPerPoint > 0 ? (long)Math.Floor((double)(afterCoupons / rule.rupeesPerPoint)) : 0;
            res.pointsRedeemApplied = Math.Max(0, Math.Min(Math.Min(req.pointsRedeemed, res.customerPoints), maxPts));
            res.loyaltyValue = res.pointsRedeemApplied * rule.rupeesPerPoint;
            res.rupeesPerPoint = rule.rupeesPerPoint;

            var totals = BillTotals(req.lines, res.otherDiscount, res.membershipDiscount, res.rewardDiscount + res.couponDiscount, res.loyaltyValue, req.pricesIncludeGst, req.defaultGstRate);
            res.taxable = totals.taxable;
            res.tax = totals.tax;
            res.total = totals.total;
            res.pointsToEarn = EarnPoints(totals.taxable, rule);
            return res;
        }

        private async Task<decimal> ComputeCouponDiscount(IDb db, InvoiceQuoteReq req, decimal eligibleSubtotal)
        {
            if (req.couponCodes == null || req.couponCodes.Count == 0 || eligibleSubtotal <= 0 || req.customerId <= 0)
                return 0;

            decimal total = 0;
            var appliedCouponIds = new List<long>();
            var cartLines = req.lines.Select(l => new CouponCartLine
            {
                id = l.id,
                kind = l.kind ?? "service",
                category = "",
                name = l.name ?? "",
                price = l.price,
                qty = l.qty,
            }).ToList();

            foreach (var code in req.couponCodes.Where(c => !string.IsNullOrWhiteSpace(c)))
            {
                var validation = await couponService.ValidateAtPosTransaction(db, new CouponValidateAtPosReq
                {
                    orgId = req.orgId,
                    locationId = req.locationId,
                    customerId = req.customerId,
                    code = code.Trim(),
                    lines = cartLines,
                    paymentMethod = req.payment ?? "",
                    alreadyAppliedCouponIds = appliedCouponIds,
                });
                if (!validation.ok) continue;
                var remaining = Math.Max(0, eligibleSubtotal - total);
                total += Math.Min(validation.amount, remaining);
                appliedCouponIds.Add(validation.couponId);
            }

            return total;
        }

        private async Task ClaimCouponCodesTransaction(IDb db, InvoiceCompleteSaleReq req, long invoiceId, long effLocation)
        {
            if (req.couponCodes == null || req.couponCodes.Count == 0 || req.customerId <= 0) return;

            var appliedCouponIds = new List<long>();
            var cartLines = req.lines.Select(l => new CouponCartLine
            {
                id = l.id,
                kind = l.kind ?? "service",
                category = "",
                name = l.name ?? "",
                price = l.price,
                qty = l.qty,
            }).ToList();

            foreach (var code in req.couponCodes.Where(c => !string.IsNullOrWhiteSpace(c)))
            {
                var validation = await couponService.ValidateAtPosTransaction(db, new CouponValidateAtPosReq
                {
                    orgId = req.orgId,
                    locationId = req.locationId,
                    customerId = req.customerId,
                    code = code.Trim(),
                    lines = cartLines,
                    paymentMethod = req.payment ?? "",
                    alreadyAppliedCouponIds = appliedCouponIds,
                });
                if (!validation.ok) continue;

                var claim = await couponService.ClaimAtPosTransaction(db, new CouponClaimAtPosReq
                {
                    orgId = req.orgId,
                    couponId = validation.couponId,
                    voucherId = validation.voucherId,
                    customerId = req.customerId,
                    invoiceId = invoiceId,
                    locationId = effLocation,
                    code = validation.code,
                    discountAmount = validation.amount,
                });
                if (!claim.success) continue;
                appliedCouponIds.Add(validation.couponId);
            }
        }

        private async Task ApplyOutletGstRules(IDb db, InvoiceQuoteReq req)
        {
            var locationId = req.locationId;
            var franchises = await franchiseService.SelectTransaction(db, new FranchiseSelectReq
            {
                orgId = req.orgId,
                locationId = locationId > 0 ? locationId : 0,
            });
            var outlet = franchises.FirstOrDefault(f => locationId <= 0 || f.locationId == locationId)
                ?? franchises.FirstOrDefault();
            var gst = OutletGstRules.Resolve(outlet?.gstin, outlet?.gstRate ?? 0, outlet?.pricesIncludeGst ?? false);
            req.defaultGstRate = gst.gstRate;
            req.pricesIncludeGst = gst.pricesIncludeGst;
            if (req.lines == null) return;
            foreach (var line in req.lines)
                line.gstRate = gst.gstRate;
        }

        private static decimal LineGstRate(InvoiceBillLine line, decimal fallback)
        {
            if (line.gstRate > 0) return line.gstRate;
            return fallback > 0 ? fallback : 0;
        }

        private static (decimal taxable, decimal tax, decimal total) BillTotals(
            List<InvoiceBillLine> lines,
            decimal otherDiscount,
            decimal membershipDiscount,
            decimal rewardDiscount,
            decimal loyaltyValue,
            bool pricesIncludeGst = false,
            decimal defaultGstRate = 0)
        {
            var subtotal = lines.Sum(l => l.price * l.qty);
            var deductions = Math.Min(otherDiscount + membershipDiscount + rewardDiscount + loyaltyValue, subtotal);
            var after = Math.Max(subtotal - deductions, 0);
            decimal tax = 0;
            if (pricesIncludeGst)
            {
                foreach (var line in lines)
                {
                    var share = subtotal > 0 ? (line.price * line.qty) / subtotal : 0;
                    var lineTotal = after * share;
                    var rate = LineGstRate(line, defaultGstRate);
                    if (rate <= 0) continue;
                    var lineTaxable = lineTotal / (1 + rate / 100m);
                    tax += lineTotal - lineTaxable;
                }
                var taxableIncl = after - tax;
                return (Math.Round(taxableIncl, 0), Math.Round(tax, 0), Math.Round(after, 0));
            }
            foreach (var line in lines)
            {
                var share = subtotal > 0 ? (line.price * line.qty) / subtotal : 0;
                tax += after * share * (LineGstRate(line, defaultGstRate) / 100m);
            }
            return (Math.Round(after, 0), Math.Round(tax, 0), Math.Round(after + tax, 0));
        }

        private sealed class LoyaltyRuleCtx
        {
            public long programId { get; set; }
            public decimal earnUnitRupees { get; set; } = 100;
            public decimal pointsPerUnit { get; set; } = 1;
            public decimal rupeesPerPoint { get; set; } = 1;
            public decimal minSpend { get; set; }
            public long expiryMonths { get; set; } = 12;
        }

        private static int ScoreLoyaltyProgram(Loyalty program, long locationId, string tier)
        {
            var score = 0;
            if (locationId > 0 && program.locationId == locationId) score += 2;
            var programTier = program.tier ?? "All";
            if (!string.Equals(programTier, "All", StringComparison.OrdinalIgnoreCase)
                && string.Equals(programTier, tier ?? "", StringComparison.OrdinalIgnoreCase))
                score += 1;
            return score;
        }

        private static LoyaltyRuleCtx ResolveLoyaltyRule(List<Loyalty> programs, Organization? org, long locationId, string tier)
        {
            var active = programs.Where(p => string.Equals(p.type, "Points", StringComparison.OrdinalIgnoreCase)
                && string.Equals(p.status, "Active", StringComparison.OrdinalIgnoreCase)).ToList();
            var program = active
                .OrderByDescending(p => ScoreLoyaltyProgram(p, locationId, tier))
                .ThenByDescending(p => p.id)
                .FirstOrDefault();
            if (program != null)
            {
                return new LoyaltyRuleCtx
                {
                    programId = program.id,
                    earnUnitRupees = program.earnUnitRupees > 0 ? program.earnUnitRupees : 100,
                    pointsPerUnit = program.pointsPerUnit > 0 ? program.pointsPerUnit : 1,
                    rupeesPerPoint = program.rupeesPerPoint > 0 ? program.rupeesPerPoint : 1,
                    minSpend = program.minSpend,
                    expiryMonths = program.expiryMonths > 0 ? program.expiryMonths : 12,
                };
            }
            return new LoyaltyRuleCtx
            {
                earnUnitRupees = org?.earnUnitRupees > 0 ? org.earnUnitRupees : 100,
                pointsPerUnit = org?.pointsPerUnit > 0 ? org.pointsPerUnit : 1,
                rupeesPerPoint = org?.rupeesPerPoint > 0 ? org.rupeesPerPoint : 1,
                minSpend = org?.loyaltyMinSpend ?? 0,
                expiryMonths = 12,
            };
        }

        private static long EarnPoints(decimal eligibleSpend, LoyaltyRuleCtx rule)
        {
            if (eligibleSpend < rule.minSpend || rule.earnUnitRupees <= 0 || rule.pointsPerUnit <= 0) return 0;
            var units = Math.Floor(eligibleSpend / rule.earnUnitRupees);
            return (long)Math.Max(0, units * rule.pointsPerUnit);
        }

        private static Invoice Map(DbDataReader reader)
        {
            return new Invoice
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                customer = reader["customer"]?.ToString() ?? "",
                outlet = reader["outlet"]?.ToString() ?? "",
                date = ReadDate(reader, "date"),
                items = reader["items"]?.ToString() ?? "",
                subtotal = ReadDecimal(reader, "subtotal"),
                discount = ReadDecimal(reader, "discount"),
                membershipDiscount = ReadDecimalOptional(reader, "membershipDiscount"),
                couponDiscount = ReadDecimalOptional(reader, "couponDiscount"),
                rewardDiscount = ReadDecimalOptional(reader, "rewardDiscount"),
                pointsValue = ReadDecimalOptional(reader, "pointsValue"),
                gstRate = ReadDecimal(reader, "gstRate"),
                tax = ReadDecimal(reader, "tax"),
                total = ReadDecimal(reader, "total"),
                payment = reader["payment"]?.ToString() ?? "",
                status = reader["status"]?.ToString() ?? "",
                createdby = reader["createdby"]?.ToString() ?? "",
                createdon = ReadDate(reader, "createdon"),
                updatedby = reader["updatedby"]?.ToString() ?? "",
                updatedon = ReadDate(reader, "updatedon"),
                customerId = ReadLong(reader, "customerId"),
                membershipId = ReadLong(reader, "membershipId"),
                invoiceNo = ReadStringOptional(reader, "invoiceNo"),
            };
        }

        private static void Bind(DbCommand cmd, IDb db, Invoice entity, bool includeId)
        {
            if (includeId)
                db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = entity.id;
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = entity.orgId;
            db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = entity.locationId;
            db.AddParameter(cmd, "customer", DbTypes.Types.String).Value = entity.customer ?? "";
            db.AddParameter(cmd, "outlet", DbTypes.Types.String).Value = entity.outlet ?? "";
            db.AddParameter(cmd, "date", DbTypes.Types.Date).Value = entity.date ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "items", DbTypes.Types.String).Value = entity.items ?? "";
            db.AddParameter(cmd, "subtotal", DbTypes.Types.Decimal).Value = entity.subtotal;
            db.AddParameter(cmd, "discount", DbTypes.Types.Decimal).Value = entity.discount;
            db.AddParameter(cmd, "membershipDiscount", DbTypes.Types.Decimal).Value = entity.membershipDiscount;
            db.AddParameter(cmd, "couponDiscount", DbTypes.Types.Decimal).Value = entity.couponDiscount;
            db.AddParameter(cmd, "rewardDiscount", DbTypes.Types.Decimal).Value = entity.rewardDiscount;
            db.AddParameter(cmd, "pointsValue", DbTypes.Types.Decimal).Value = entity.pointsValue;
            db.AddParameter(cmd, "gstRate", DbTypes.Types.Decimal).Value = entity.gstRate;
            db.AddParameter(cmd, "tax", DbTypes.Types.Decimal).Value = entity.tax;
            db.AddParameter(cmd, "total", DbTypes.Types.Decimal).Value = entity.total;
            db.AddParameter(cmd, "payment", DbTypes.Types.String).Value = entity.payment ?? "";
            db.AddParameter(cmd, "status", DbTypes.Types.String).Value = entity.status ?? "";
            db.AddParameter(cmd, "createdby", DbTypes.Types.String).Value = entity.createdby ?? "";
            db.AddParameter(cmd, "createdon", DbTypes.Types.Date).Value = entity.createdon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value = entity.updatedby ?? "";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = entity.updatedon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "customerId", DbTypes.Types.Long).Value = entity.customerId;
            db.AddParameter(cmd, "membershipId", DbTypes.Types.Long).Value = entity.membershipId;
            db.AddParameter(cmd, "clientRequestId", DbTypes.Types.String).Value = entity.clientRequestId ?? "";
            db.AddParameter(cmd, "invoiceNo", DbTypes.Types.String).Value = entity.invoiceNo ?? "";
        }

        private async Task<Invoice?> FindByClientRequestIdTransaction(IDb db, long orgId, string clientRequestId)
        {
            await EnsureInvoiceClientRequestColumn(db);
            await InvoiceNumbering.EnsureSchema(db);
            var query = @"
                SELECT id, ""orgId"", ""locationId"", customer, outlet, date, items, subtotal, discount,
                       ""membershipDiscount"", ""couponDiscount"", ""rewardDiscount"", ""pointsValue"",
                       ""gstRate"", tax, total, payment, status, createdby, createdon, updatedby, updatedon, ""customerId"", ""membershipId"", " + InvoiceNoSelectExpr() + @"
                FROM invoices
                WHERE ""orgId"" = @orgId AND ""clientRequestId"" = @clientRequestId
                LIMIT 1";
            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "clientRequestId", DbTypes.Types.String).Value = clientRequestId;
            using var reader = await db.Execute(cmd);
            if (!await reader.ReadAsync()) return null;
            return Map(reader);
        }

        private static async Task EnsureInvoiceClientRequestColumn(IDb db)
        {
            if (invoiceClientRequestColumnReady) return;
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""clientRequestId"" text;"));
            invoiceClientRequestColumnReady = true;
        }

        private static async Task EnsureInvoiceDiscountColumns(IDb db)
        {
            if (invoiceDiscountColumnsReady) return;
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""membershipDiscount"" numeric DEFAULT 0;"));
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""couponDiscount"" numeric DEFAULT 0;"));
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""rewardDiscount"" numeric DEFAULT 0;"));
            await db.ExecuteNonQuery(db.GetCommand(
                @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""pointsValue"" numeric DEFAULT 0;"));
            invoiceDiscountColumnsReady = true;
        }

        private static long ReadLong(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToInt64(value);
        }

        private static string InvoiceNoSelectExpr() => InvoiceNoSelectExpr(InvoiceNumbering.InvoiceNoColumnAvailable);

        private static string InvoiceNoSelectExpr(bool available) => available ? @"""invoiceNo""" : @"'' AS ""invoiceNo""";

        private DbCommand BuildSelectCommand(IDb db, InvoiceSelectReq req, string query)
        {
            var qb = querybuilderprovider.GetQueryBuilder(query);
            if (req.id > 0)
                qb.AddParameter("id", "=", "id", req.id, DbTypes.Types.Long);
            if (req.orgId > 0)
                qb.AddParameter(@"""orgId""", "=", "orgId", req.orgId, DbTypes.Types.Long);
            if (req.locationId > 0)
                qb.AddParameter(@"""locationId""", "=", "locationId", req.locationId, DbTypes.Types.Long);
            if (!string.IsNullOrWhiteSpace(req.status))
                qb.AddParameter("status", "=", "status", req.status, DbTypes.Types.String);
            else
                qb.AddParameter("status", "<>", "status", "Inactive", DbTypes.Types.String);
            qb.AddOrderBy(QueryBuilder.Order.DESC, "id");
            return qb.GetCommand(db);
        }

        private static string ReadStringOptional(DbDataReader reader, string column)
        {
            try
            {
                var ord = reader.GetOrdinal(column);
                var value = reader.GetValue(ord);
                return value == DBNull.Value ? "" : value?.ToString() ?? "";
            }
            catch (IndexOutOfRangeException)
            {
                return "";
            }
        }

        private static decimal ReadDecimalOptional(DbDataReader reader, string column)
        {
            try
            {
                var ord = reader.GetOrdinal(column);
                var value = reader.GetValue(ord);
                return value == DBNull.Value ? 0 : Convert.ToDecimal(value);
            }
            catch (IndexOutOfRangeException)
            {
                return 0;
            }
        }

        private static decimal ReadDecimal(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToDecimal(value);
        }

        private static DateTime? ReadDate(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? null : Convert.ToDateTime(value);
        }
    }
}
