package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;

import java.math.BigDecimal;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class BankCreditsResponse {

    private String dossierId;
    private String month;
    private String category;
    private int totalCount;
    private BigDecimal totalAmount;
    private List<TransactionRecordResponse> credits;
}
