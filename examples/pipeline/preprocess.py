"""Scale feature columns to zero mean and unit variance."""


def normalize(rows, scale=None):
    """Return standardized rows and the (means, deviations) that were applied."""
    if scale is None:
        columns = list(zip(*rows))
        means = [sum(column) / len(column) for column in columns]
        deviations = [(sum((value - mean) ** 2 for value in column) / len(column)) ** 0.5 or 1.0
                      for column, mean in zip(columns, means)]
        scale = (means, deviations)
    means, deviations = scale
    scaled = [[(value - mean) / deviation for value, mean, deviation in zip(row, means, deviations)] for row in rows]
    return scaled, scale
