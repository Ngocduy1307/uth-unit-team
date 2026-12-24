package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.DebtListResponse;
import vn.unit.affordability.financial.dto.DebtRecordRequest;
import vn.unit.affordability.financial.dto.DebtRecordResponse;
import vn.unit.affordability.financial.dto.ExpenseListResponse;
import vn.unit.affordability.financial.dto.ExpenseRequest;
import vn.unit.affordability.financial.dto.ExpenseResponse;
import vn.unit.affordability.financial.dto.ObligationsSummaryResponse;
import vn.unit.affordability.financial.dto.PayrollDeductionRequest;
import vn.unit.affordability.financial.dto.PayrollDeductionResponse;
import vn.unit.affordability.financial.dto.RepaymentScheduleRequest;
import vn.unit.affordability.financial.dto.RepaymentScheduleResponse;
import vn.unit.affordability.financial.model.DebtRecord;
import vn.unit.affordability.financial.model.Expense;
import vn.unit.affordability.financial.model.PayrollDeduction;
import vn.unit.affordability.financial.model.PayrollRecord;
import vn.unit.affordability.financial.model.RepaymentSchedule;
import vn.unit.affordability.financial.repository.DebtRecordRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.PayrollDeductionRepository;
import vn.unit.affordability.financial.repository.PayrollRecordRepository;
import vn.unit.affordability.financial.repository.RepaymentScheduleRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ExpenseDebtRepaymentService {

    private static final BigDecimal MONTHS_PER_QUARTER = new BigDecimal("3");
    private static final BigDecimal MONTHS_PER_YEAR = new BigDecimal("12");

    private static final Set<String> VALID_FREQUENCIES = Set.of("MONTHLY", "QUARTERLY", "YEARLY", "ONE_TIME");
    private static final Set<String> VALID_EXPENSE_SOURCES = Set.of("MANUAL", "BANK_STATEMENT", "DATA_AI");
    private static final Set<String> VALID_DEBT_TYPES = Set.of(
            "MORTGAGE", "AUTO_LOAN", "PERSONAL_LOAN", "CREDIT_CARD", "OTHER");
    private static final Set<String> VALID_DEBT_STATUSES = Set.of("ACTIVE", "PAID_OFF", "RESTRUCTURED");
    private static final Set<String> VALID_DEDUCTION_TYPES = Set.of(
            "TAX", "INSURANCE", "LOAN_DEDUCTION", "ADVANCE", "OTHER");
    private static final Set<String> VALID_SCHEDULE_STATUSES = Set.of("UPCOMING", "PAID", "OVERDUE");

    private final DossierRepository dossierRepository;
    private final ExpenseRepository expenseRepository;
    private final DebtRecordRepository debtRecordRepository;
    private final PayrollDeductionRepository payrollDeductionRepository;
    private final PayrollRecordRepository payrollRecordRepository;
    private final RepaymentScheduleRepository repaymentScheduleRepository;
    private final AuditLogRepository auditLogRepository;

    @Transactional
    public ExpenseResponse createExpense(
            String dossierId,
            ExpenseRequest request,
            String idempotencyHeader,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        String idempotencyKey = resolveIdempotencyKey(idempotencyHeader, request.getIdempotencyKey());
        if (idempotencyKey != null) {
            Optional<Expense> existing = expenseRepository.findByIdempotencyKey(idempotencyKey);
            if (existing.isPresent()) {
                if (!existing.get().getDossierId().equals(dossierId)) {
                    throw new BusinessValidationException("Idempotency-Key already used for another dossier");
                }
                return toExpenseResponse(existing.get());
            }
        }

        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        String frequency = normalizeEnum(request.getFrequency(), "MONTHLY", VALID_FREQUENCIES, "frequency");
        String source = normalizeEnum(request.getSource(), "MANUAL", VALID_EXPENSE_SOURCES, "source");
        boolean isRecurring = request.getIsRecurring() != null
                ? request.getIsRecurring()
                : !"ONE_TIME".equals(frequency);
        BigDecimal amount = scaleMoney(request.getAmount());
        BigDecimal monthlyEquivalent = computeMonthlyEquivalent(amount, frequency, isRecurring);

        Expense entity = Expense.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .category(request.getCategory().trim().toUpperCase(Locale.ROOT))
                .description(trimOrNull(request.getDescription()))
                .amount(amount)
                .frequency(frequency)
                .monthlyEquivalent(monthlyEquivalent)
                .source(source)
                .isRecurring(isRecurring)
                .idempotencyKey(idempotencyKey)
                .createdBy(actorId)
                .build();

        Expense saved = expenseRepository.save(entity);
        recordAudit(
                dossierId,
                "EXPENSE",
                saved.getId(),
                "CREATE",
                null,
                saved.getCategory() + ":" + saved.getMonthlyEquivalent(),
                actorId,
                "MAKER",
                request.getReason().trim()
        );
        return toExpenseResponse(saved);
    }

    public ExpenseListResponse getExpenses(String dossierId, String actorRoles, String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        List<ExpenseResponse> items = expenseRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)
                .stream()
                .map(this::toExpenseResponse)
                .toList();
        BigDecimal totalMonthly = items.stream()
                .map(ExpenseResponse::getMonthlyEquivalent)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        return ExpenseListResponse.builder()
                .dossierId(dossierId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .totalCount(items.size())
                .totalMonthlyExpenses(totalMonthly)
                .expenses(items)
                .build();
    }

    @Transactional
    public ExpenseResponse updateExpense(
            String dossierId,
            String expenseId,
            ExpenseRequest request,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);
        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        Expense existing = expenseRepository.findByIdAndDossierId(expenseId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Expense not found: " + expenseId));

        String oldVal = existing.getCategory() + ":" + existing.getMonthlyEquivalent();
        String frequency = normalizeEnum(request.getFrequency(), existing.getFrequency(), VALID_FREQUENCIES, "frequency");
        String source = normalizeEnum(request.getSource(), existing.getSource(), VALID_EXPENSE_SOURCES, "source");
        boolean isRecurring = request.getIsRecurring() != null
                ? request.getIsRecurring()
                : !"ONE_TIME".equals(frequency);
        BigDecimal amount = scaleMoney(request.getAmount());
        BigDecimal monthlyEquivalent = computeMonthlyEquivalent(amount, frequency, isRecurring);

        existing.setDossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L);
        existing.setCategory(request.getCategory().trim().toUpperCase(Locale.ROOT));
        existing.setDescription(trimOrNull(request.getDescription()));
        existing.setAmount(amount);
        existing.setFrequency(frequency);
        existing.setMonthlyEquivalent(monthlyEquivalent);
        existing.setSource(source);
        existing.setIsRecurring(isRecurring);

        Expense saved = expenseRepository.save(existing);
        recordAudit(
                dossierId,
                "EXPENSE",
                saved.getId(),
                "UPDATE",
                oldVal,
                saved.getCategory() + ":" + saved.getMonthlyEquivalent(),
                actorId,
                "MAKER",
                request.getReason().trim()
        );
        return toExpenseResponse(saved);
    }

    @Transactional
    public void deleteExpense(
            String dossierId,
            String expenseId,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        Expense existing = expenseRepository.findByIdAndDossierId(expenseId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Expense not found: " + expenseId));

        expenseRepository.delete(existing);
        recordAudit(
                dossierId,
                "EXPENSE",
                expenseId,
                "DELETE",
                existing.getCategory() + ":" + existing.getMonthlyEquivalent(),
                null,
                actorId,
                "MAKER",
                "Deleted expense record"
        );
    }

    @Transactional
    public DebtRecordResponse createDebt(
            String dossierId,
            DebtRecordRequest request,
            String idempotencyHeader,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        String idempotencyKey = resolveIdempotencyKey(idempotencyHeader, request.getIdempotencyKey());
        if (idempotencyKey != null) {
            Optional<DebtRecord> existing = debtRecordRepository.findByIdempotencyKey(idempotencyKey);
            if (existing.isPresent()) {
                if (!existing.get().getDossierId().equals(dossierId)) {
                    throw new BusinessValidationException("Idempotency-Key already used for another dossier");
                }
                return toDebtResponse(existing.get());
            }
        }

        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        String debtType = normalizeEnum(request.getDebtType(), null, VALID_DEBT_TYPES, "debtType");
        String status = normalizeEnum(request.getStatus(), "ACTIVE", VALID_DEBT_STATUSES, "status");

        DebtRecord entity = DebtRecord.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .lenderName(request.getLenderName().trim())
                .debtType(debtType)
                .principalAmount(request.getPrincipalAmount() != null
                        ? scaleMoney(request.getPrincipalAmount())
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
                .outstandingBalance(scaleMoney(request.getOutstandingBalance()))
                .interestRate(request.getInterestRate() != null
                        ? request.getInterestRate().setScale(3, RoundingMode.HALF_UP)
                        : BigDecimal.ZERO.setScale(3, RoundingMode.HALF_UP))
                .monthlyPayment(scaleMoney(request.getMonthlyPayment()))
                .remainingMonths(request.getRemainingMonths())
                .status(status)
                .idempotencyKey(idempotencyKey)
                .createdBy(actorId)
                .build();

        DebtRecord saved = debtRecordRepository.save(entity);
        recordAudit(
                dossierId,
                "DEBT_RECORD",
                saved.getId(),
                "CREATE",
                null,
                saved.getDebtType() + ":" + saved.getMonthlyPayment(),
                actorId,
                "MAKER",
                request.getReason().trim()
        );
        return toDebtResponse(saved);
    }

    public DebtListResponse getDebts(String dossierId, String actorRoles, String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        List<DebtRecordResponse> items = debtRecordRepository.findByDossierIdOrderByCreatedAtAsc(dossierId)
                .stream()
                .map(this::toDebtResponse)
                .toList();

        BigDecimal totalMonthlyPayments = items.stream()
                .filter(d -> !"PAID_OFF".equalsIgnoreCase(d.getStatus()))
                .map(DebtRecordResponse::getMonthlyPayment)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        BigDecimal totalOutstanding = items.stream()
                .filter(d -> !"PAID_OFF".equalsIgnoreCase(d.getStatus()))
                .map(DebtRecordResponse::getOutstandingBalance)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        return DebtListResponse.builder()
                .dossierId(dossierId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .totalCount(items.size())
                .totalMonthlyDebtPayments(totalMonthlyPayments)
                .totalOutstandingBalance(totalOutstanding)
                .debts(items)
                .build();
    }

    @Transactional
    public DebtRecordResponse updateDebt(
            String dossierId,
            String debtId,
            DebtRecordRequest request,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);
        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        DebtRecord existing = debtRecordRepository.findByIdAndDossierId(debtId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Debt record not found: " + debtId));

        String oldVal = existing.getStatus() + ":" + existing.getMonthlyPayment();
        String debtType = normalizeEnum(request.getDebtType(), existing.getDebtType(), VALID_DEBT_TYPES, "debtType");
        String status = normalizeEnum(request.getStatus(), existing.getStatus(), VALID_DEBT_STATUSES, "status");

        existing.setDossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L);
        existing.setLenderName(request.getLenderName().trim());
        existing.setDebtType(debtType);
        if (request.getPrincipalAmount() != null) {
            existing.setPrincipalAmount(scaleMoney(request.getPrincipalAmount()));
        }
        existing.setOutstandingBalance(scaleMoney(request.getOutstandingBalance()));
        if (request.getInterestRate() != null) {
            existing.setInterestRate(request.getInterestRate().setScale(3, RoundingMode.HALF_UP));
        }
        existing.setMonthlyPayment(scaleMoney(request.getMonthlyPayment()));
        existing.setRemainingMonths(request.getRemainingMonths());
        existing.setStatus(status);

        DebtRecord saved = debtRecordRepository.save(existing);
        recordAudit(
                dossierId,
                "DEBT_RECORD",
                saved.getId(),
                "UPDATE",
                oldVal,
                saved.getStatus() + ":" + saved.getMonthlyPayment(),
                actorId,
                "MAKER",
                request.getReason().trim()
        );
        return toDebtResponse(saved);
    }

    @Transactional
    public void deleteDebt(
            String dossierId,
            String debtId,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        DebtRecord existing = debtRecordRepository.findByIdAndDossierId(debtId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Debt record not found: " + debtId));

        debtRecordRepository.delete(existing);
        recordAudit(
                dossierId,
                "DEBT_RECORD",
                debtId,
                "DELETE",
                existing.getDebtType() + ":" + existing.getMonthlyPayment(),
                null,
                actorId,
                "MAKER",
                "Deleted debt record"
        );
    }

    @Transactional
    public RepaymentScheduleResponse addRepaymentSchedule(
            String dossierId,
            String debtId,
            RepaymentScheduleRequest request,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);
        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        DebtRecord debt = debtRecordRepository.findByIdAndDossierId(debtId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Debt record not found: " + debtId));

        if (repaymentScheduleRepository.findByDebtRecordIdAndInstallmentNumber(
                debt.getId(), request.getInstallmentNumber()).isPresent()) {
            throw new BusinessValidationException(
                    "Installment number already exists for debt: " + request.getInstallmentNumber());
        }

        String status = normalizeEnum(request.getStatus(), "UPCOMING", VALID_SCHEDULE_STATUSES, "status");
        OffsetDateTime paidAt = "PAID".equals(status)
                ? (request.getPaidAt() != null ? request.getPaidAt() : OffsetDateTime.now())
                : request.getPaidAt();

        RepaymentSchedule schedule = RepaymentSchedule.builder()
                .id(UUID.randomUUID().toString())
                .debtRecordId(debt.getId())
                .dossierId(dossierId)
                .installmentNumber(request.getInstallmentNumber())
                .dueDate(request.getDueDate())
                .principalDue(request.getPrincipalDue() != null
                        ? scaleMoney(request.getPrincipalDue())
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
                .interestDue(request.getInterestDue() != null
                        ? scaleMoney(request.getInterestDue())
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
                .totalDue(scaleMoney(request.getTotalDue()))
                .status(status)
                .paidAt(paidAt)
                .build();

        RepaymentSchedule saved = repaymentScheduleRepository.save(schedule);
        recordAudit(
                dossierId,
                "REPAYMENT_SCHEDULE",
                saved.getId(),
                "CREATE",
                null,
                "debt=" + debtId + ",installment=" + saved.getInstallmentNumber() + ",total=" + saved.getTotalDue(),
                actorId,
                "MAKER",
                "Added repayment schedule installment"
        );
        return toScheduleResponse(saved);
    }

    public List<RepaymentScheduleResponse> getRepaymentSchedules(
            String dossierId,
            String debtId,
            String actorRoles,
            String actorBankId) {
        requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        debtRecordRepository.findByIdAndDossierId(debtId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Debt record not found: " + debtId));
        return repaymentScheduleRepository
                .findByDebtRecordIdAndDossierIdOrderByInstallmentNumberAsc(debtId, dossierId)
                .stream()
                .map(this::toScheduleResponse)
                .toList();
    }

    @Transactional
    public PayrollDeductionResponse createPayrollDeduction(
            String dossierId,
            PayrollDeductionRequest request,
            String idempotencyHeader,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        String idempotencyKey = resolveIdempotencyKey(idempotencyHeader, request.getIdempotencyKey());
        if (idempotencyKey != null) {
            Optional<PayrollDeduction> existing = payrollDeductionRepository.findByIdempotencyKey(idempotencyKey);
            if (existing.isPresent()) {
                if (!existing.get().getDossierId().equals(dossierId)) {
                    throw new BusinessValidationException("Idempotency-Key already used for another dossier");
                }
                return toDeductionResponse(existing.get());
            }
        }

        verifyExpectedVersion(dossier, request.getExpectedDossierVersion());

        String payrollRecordId = trimOrNull(request.getPayrollRecordId());
        if (payrollRecordId != null) {
            PayrollRecord payroll = payrollRecordRepository.findById(payrollRecordId)
                    .orElseThrow(() -> new ResourceNotFoundException("Payroll record not found: " + payrollRecordId));
            if (!dossierId.equals(payroll.getDossierId())) {
                throw new BusinessValidationException("Payroll record does not belong to dossier: " + dossierId);
            }
        }

        String deductionType = normalizeEnum(
                request.getDeductionType(), null, VALID_DEDUCTION_TYPES, "deductionType");

        PayrollDeduction entity = PayrollDeduction.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .payrollRecordId(payrollRecordId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .deductionType(deductionType)
                .description(trimOrNull(request.getDescription()))
                .amount(scaleMoney(request.getAmount()))
                .payPeriod(request.getPayPeriod().trim())
                .idempotencyKey(idempotencyKey)
                .createdBy(actorId)
                .build();

        PayrollDeduction saved = payrollDeductionRepository.save(entity);
        recordAudit(
                dossierId,
                "PAYROLL_DEDUCTION",
                saved.getId(),
                "CREATE",
                null,
                saved.getDeductionType() + ":" + saved.getAmount(),
                actorId,
                "MAKER",
                "Created payroll deduction"
        );
        return toDeductionResponse(saved);
    }

    public List<PayrollDeductionResponse> getPayrollDeductions(
            String dossierId,
            String actorRoles,
            String actorBankId) {
        requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        return payrollDeductionRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc(dossierId)
                .stream()
                .map(this::toDeductionResponse)
                .toList();
    }

    @Transactional
    public void deletePayrollDeduction(
            String dossierId,
            String deductionId,
            String actorId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        requireEditableDossier(dossier);

        PayrollDeduction existing = payrollDeductionRepository.findByIdAndDossierId(deductionId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Payroll deduction not found: " + deductionId));

        payrollDeductionRepository.delete(existing);
        recordAudit(
                dossierId,
                "PAYROLL_DEDUCTION",
                deductionId,
                "DELETE",
                existing.getDeductionType() + ":" + existing.getAmount(),
                null,
                actorId,
                "MAKER",
                "Deleted payroll deduction"
        );
    }

    public ObligationsSummaryResponse getObligationsSummary(
            String dossierId,
            String actorRoles,
            String actorBankId) {
        Dossier dossier = requireAuthorizedDossier(dossierId, actorRoles, actorBankId);
        ExpenseListResponse expenseList = getExpenses(dossierId, actorRoles, actorBankId);
        DebtListResponse debtList = getDebts(dossierId, actorRoles, actorBankId);
        List<PayrollDeductionResponse> deductions = getPayrollDeductions(dossierId, actorRoles, actorBankId);
        List<RepaymentScheduleResponse> schedules = repaymentScheduleRepository
                .findByDossierIdOrderByDueDateAscInstallmentNumberAsc(dossierId)
                .stream()
                .map(this::toScheduleResponse)
                .toList();

        BigDecimal totalDeductions = deductions.stream()
                .map(PayrollDeductionResponse::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);

        BigDecimal totalObligations = expenseList.getTotalMonthlyExpenses()
                .add(debtList.getTotalMonthlyDebtPayments())
                .add(totalDeductions)
                .setScale(2, RoundingMode.HALF_UP);

        return ObligationsSummaryResponse.builder()
                .dossierId(dossierId)
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .totalMonthlyExpenses(expenseList.getTotalMonthlyExpenses())
                .totalMonthlyDebtPayments(debtList.getTotalMonthlyDebtPayments())
                .totalPayrollDeductions(totalDeductions)
                .totalMonthlyObligations(totalObligations)
                .expenses(expenseList.getExpenses())
                .debts(debtList.getDebts())
                .payrollDeductions(deductions)
                .repaymentSchedules(schedules)
                .build();
    }

    private BigDecimal computeMonthlyEquivalent(BigDecimal amount, String frequency, boolean isRecurring) {
        if (!isRecurring || "ONE_TIME".equals(frequency)) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return switch (frequency) {
            case "QUARTERLY" -> amount.divide(MONTHS_PER_QUARTER, 2, RoundingMode.HALF_UP);
            case "YEARLY" -> amount.divide(MONTHS_PER_YEAR, 2, RoundingMode.HALF_UP);
            default -> amount;
        };
    }

    private Dossier requireAuthorizedDossier(String dossierId, String actorRoles, String actorBankId) {
        Dossier dossier = dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));

        if (actorBankId != null && !actorBankId.isBlank() && !hasRole(actorRoles, "ADMIN")) {
            String dossierBank = dossier.getBankCode();
            if (dossierBank != null && !dossierBank.isBlank()
                    && !"MANUAL".equalsIgnoreCase(dossierBank)
                    && !"DEMO-BANK".equalsIgnoreCase(dossierBank)
                    && !dossierBank.equalsIgnoreCase(actorBankId.trim())) {
                throw new ForbiddenOperationException("Access denied for dossier belonging to another bank");
            }
        }
        return dossier;
    }

    private boolean hasRole(String actorRoles, String targetRole) {
        if (actorRoles == null || actorRoles.isBlank()) {
            return false;
        }
        for (String role : actorRoles.split(",")) {
            String normalized = role.trim().toUpperCase(Locale.ROOT);
            if (normalized.startsWith("ROLE_")) {
                normalized = normalized.substring(5);
            }
            if (targetRole.equals(normalized)) {
                return true;
            }
        }
        return false;
    }

    private void requireEditableDossier(Dossier dossier) {
        if ("PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())
                || "APPROVED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier is locked while status is " + dossier.getStatus());
        }
    }

    private void verifyExpectedVersion(Dossier dossier, Long expectedVersion) {
        if (expectedVersion == null) {
            return;
        }
        Long currentVersion = dossier.getVersion() != null ? dossier.getVersion() : 0L;
        if (!Objects.equals(expectedVersion, currentVersion)) {
            throw new ObjectOptimisticLockingFailureException(Dossier.class, dossier.getId());
        }
    }

    private String resolveIdempotencyKey(String headerKey, String bodyKey) {
        if (headerKey != null && !headerKey.isBlank()) {
            return headerKey.trim();
        }
        if (bodyKey != null && !bodyKey.isBlank()) {
            return bodyKey.trim();
        }
        return null;
    }

    private String normalizeEnum(String value, String defaultValue, Set<String> allowed, String fieldName) {
        String candidate = (value == null || value.isBlank()) ? defaultValue : value.trim().toUpperCase(Locale.ROOT);
        if (candidate == null || !allowed.contains(candidate)) {
            throw new BusinessValidationException("Invalid " + fieldName + ": " + value);
        }
        return candidate;
    }

    private BigDecimal scaleMoney(BigDecimal val) {
        return val.setScale(2, RoundingMode.HALF_UP);
    }

    private String trimOrNull(String value) {
        return (value == null || value.isBlank()) ? null : value.trim();
    }

    private void recordAudit(
            String dossierId,
            String entityName,
            String entityId,
            String action,
            String oldValue,
            String newValue,
            String actorId,
            String actorRole,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName(entityName)
                .entityId(entityId)
                .action(action)
                .fieldName(entityName.toLowerCase(Locale.ROOT))
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole(actorRole)
                .reason(reason)
                .build();
        auditLogRepository.save(log);
    }

    private ExpenseResponse toExpenseResponse(Expense e) {
        return ExpenseResponse.builder()
                .id(e.getId())
                .dossierId(e.getDossierId())
                .dossierVersion(e.getDossierVersion())
                .category(e.getCategory())
                .description(e.getDescription())
                .amount(e.getAmount())
                .frequency(e.getFrequency())
                .monthlyEquivalent(e.getMonthlyEquivalent())
                .source(e.getSource())
                .isRecurring(e.getIsRecurring())
                .idempotencyKey(e.getIdempotencyKey())
                .createdBy(e.getCreatedBy())
                .createdAt(e.getCreatedAt())
                .updatedAt(e.getUpdatedAt())
                .build();
    }

    private DebtRecordResponse toDebtResponse(DebtRecord d) {
        return DebtRecordResponse.builder()
                .id(d.getId())
                .dossierId(d.getDossierId())
                .dossierVersion(d.getDossierVersion())
                .lenderName(d.getLenderName())
                .debtType(d.getDebtType())
                .principalAmount(d.getPrincipalAmount())
                .outstandingBalance(d.getOutstandingBalance())
                .interestRate(d.getInterestRate())
                .monthlyPayment(d.getMonthlyPayment())
                .remainingMonths(d.getRemainingMonths())
                .status(d.getStatus())
                .idempotencyKey(d.getIdempotencyKey())
                .createdBy(d.getCreatedBy())
                .createdAt(d.getCreatedAt())
                .updatedAt(d.getUpdatedAt())
                .build();
    }

    private PayrollDeductionResponse toDeductionResponse(PayrollDeduction p) {
        return PayrollDeductionResponse.builder()
                .id(p.getId())
                .dossierId(p.getDossierId())
                .payrollRecordId(p.getPayrollRecordId())
                .dossierVersion(p.getDossierVersion())
                .deductionType(p.getDeductionType())
                .description(p.getDescription())
                .amount(p.getAmount())
                .payPeriod(p.getPayPeriod())
                .idempotencyKey(p.getIdempotencyKey())
                .createdBy(p.getCreatedBy())
                .createdAt(p.getCreatedAt())
                .build();
    }

    private RepaymentScheduleResponse toScheduleResponse(RepaymentSchedule s) {
        return RepaymentScheduleResponse.builder()
                .id(s.getId())
                .debtRecordId(s.getDebtRecordId())
                .dossierId(s.getDossierId())
                .installmentNumber(s.getInstallmentNumber())
                .dueDate(s.getDueDate())
                .principalDue(s.getPrincipalDue())
                .interestDue(s.getInterestDue())
                .totalDue(s.getTotalDue())
                .status(s.getStatus())
                .paidAt(s.getPaidAt())
                .createdAt(s.getCreatedAt())
                .build();
    }
}
