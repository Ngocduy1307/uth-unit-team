package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.CreditClassification;
import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;

/**
 * Normalized bank credit row for income classification, reconciliation, and ledger construction
 * (RFP INC 03..08, KAN-112, KAN-188).
 */
@Value
@Jacksonized
@Builder
public class IncomeCreditInput {

    /**
     * Durable deduplication key across repeated imports (INC 03).
     */
    String transactionKey;
    String accountId;
    LocalDate receiptDate;

    /**
     * Earning period if explicitly linked; otherwise derived from receiptDate or matched payroll period.
     */
    YearMonth earningPeriod;

    BigDecimal amount;
    String currency;
    CreditClassification classification;
    String description;

    /**
     * Optional OCR/extraction confidence in [0, 1]. Low confidence stays unresolved until staff verified.
     */
    BigDecimal extractionConfidence;
    boolean verifiedByStaff;

    /**
     * True if a bank-approved evidenced policy explicitly admits this variable/bonus/allowance item (INC 08).
     */
    boolean admittedByApprovedRule;
    String exclusionOrDecisionReason;
}
