package vn.unit.affordability.statement.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NormalizeStatementRequest {

    private String accountId;
    private String externalCaseId;
    private Boolean fetchFromDataAi;
    private String source;
    private List<RawTransactionInput> transactions;
}
